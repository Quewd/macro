//! PayPal Orders v2 over HTTP: one-time checkout orders for the marketplace.

use serde::Deserialize;
use serde_json::json;

use super::{HttpPayPalApi, Link, PayPalApiError, approve_url};
use crate::domain::marketplace_orders::{
    CaptureFacts, PayPalOrderFacts, PayPalOrderStatus, amount_to_cents, cents_to_amount,
};
use crate::service::marketplace_orders::{CreatedPayPalOrder, NewPayPalOrder, PayPalOrdersApi};
use crate::service::paypal_billing::{PayPalApi, WebhookSignature};

#[cfg(test)]
mod test;

/// The buyer sees this on PayPal's approval page.
const BRAND_NAME: &str = "Quewd";

#[derive(Deserialize)]
struct Money {
    currency_code: String,
    value: String,
}

#[derive(Deserialize)]
struct Capture {
    id: String,
    status: String,
    amount: Option<Money>,
}

#[derive(Deserialize, Default)]
struct Payments {
    #[serde(default)]
    captures: Vec<Capture>,
}

#[derive(Deserialize)]
struct PurchaseUnit {
    custom_id: Option<String>,
    amount: Option<Money>,
    #[serde(default)]
    payments: Option<Payments>,
}

#[derive(Deserialize)]
struct OrderResponse {
    id: String,
    status: Option<String>,
    #[serde(default)]
    purchase_units: Vec<PurchaseUnit>,
    #[serde(default)]
    links: Vec<Link>,
}

fn money(amount: Option<Money>) -> Result<(i64, String), PayPalApiError> {
    let amount = amount.ok_or(PayPalApiError::Unexpected("no amount"))?;
    let cents = amount_to_cents(&amount.value).ok_or(PayPalApiError::Unexpected("bad amount"))?;
    Ok((cents, amount.currency_code))
}

/// PayPal's order as facts (`Prefer: return=representation` returns the
/// whole order from create and capture as well).
fn facts(response: OrderResponse) -> Result<PayPalOrderFacts, PayPalApiError> {
    let status = response
        .status
        .as_deref()
        .and_then(PayPalOrderStatus::parse)
        .ok_or(PayPalApiError::Unexpected("unknown order status"))?;
    let mut units = response.purchase_units.into_iter();
    let unit = units
        .next()
        .ok_or(PayPalApiError::Unexpected("no purchase unit"))?;
    if units.next().is_some() {
        return Err(PayPalApiError::Unexpected("more than one purchase unit"));
    }
    let (amount_cents, currency) = money(unit.amount)?;
    let captures = unit
        .payments
        .unwrap_or_default()
        .captures
        .into_iter()
        .map(|capture| {
            let (amount_cents, currency) = money(capture.amount)?;
            Ok(CaptureFacts {
                id: capture.id,
                status: capture.status,
                amount_cents,
                currency,
            })
        })
        .collect::<Result<Vec<_>, PayPalApiError>>()?;
    Ok(PayPalOrderFacts {
        id: response.id,
        status,
        custom_id: unit.custom_id,
        amount_cents,
        currency,
        captures,
        approve_url: approve_url(&response.links).ok(),
    })
}

impl HttpPayPalApi {
    async fn read_order(&self, id: &str) -> Result<Option<PayPalOrderFacts>, PayPalApiError> {
        let response = self
            .request(
                reqwest::Method::GET,
                &format!("/v2/checkout/orders/{}", urlencoding::encode(id)),
            )
            .await?
            .send()
            .await?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !response.status().is_success() {
            return Err(PayPalApiError::Status(response.status().as_u16()));
        }
        facts(response.json().await?).map(Some)
    }
}

impl PayPalOrdersApi for HttpPayPalApi {
    type Error = PayPalApiError;

    #[tracing::instrument(name = "paypal.create_order", skip_all, fields(paypal_order_id = tracing::field::Empty), err)]
    async fn create_order(
        &self,
        request: &NewPayPalOrder,
    ) -> Result<CreatedPayPalOrder, PayPalApiError> {
        let order_id = request.order_id.to_string();
        let response = self
            .request(reqwest::Method::POST, "/v2/checkout/orders")
            .await?
            .header("PayPal-Request-Id", format!("create-{order_id}"))
            .header("Prefer", "return=representation")
            .json(&json!({
                "intent": "CAPTURE",
                "purchase_units": [{
                    "reference_id": order_id,
                    "custom_id": order_id,
                    "description": request.description,
                    "amount": {
                        "currency_code": request.currency,
                        "value": cents_to_amount(request.amount_cents),
                    },
                }],
                "application_context": {
                    "brand_name": BRAND_NAME,
                    "user_action": "PAY_NOW",
                    "shipping_preference": "NO_SHIPPING",
                    "return_url": request.return_url,
                    "cancel_url": request.cancel_url,
                },
            }))
            .send()
            .await?;
        if !response.status().is_success() {
            return Err(PayPalApiError::Status(response.status().as_u16()));
        }
        let created: OrderResponse = response.json().await?;
        tracing::Span::current().record("paypal_order_id", created.id.as_str());
        Ok(CreatedPayPalOrder {
            approve_url: approve_url(&created.links)?,
            id: created.id,
        })
    }

    #[tracing::instrument(name = "paypal.get_order", skip_all, fields(paypal_order_id = %id), err)]
    async fn order(&self, id: &str) -> Result<Option<PayPalOrderFacts>, PayPalApiError> {
        self.read_order(id).await
    }

    #[tracing::instrument(name = "paypal.capture_order", skip_all, fields(paypal_order_id = %id), err)]
    async fn capture(
        &self,
        id: &str,
        request_id: &str,
    ) -> Result<PayPalOrderFacts, PayPalApiError> {
        let response = self
            .request(
                reqwest::Method::POST,
                &format!("/v2/checkout/orders/{}/capture", urlencoding::encode(id)),
            )
            .await?
            .header("PayPal-Request-Id", format!("capture-{request_id}"))
            .header("Prefer", "return=representation")
            .json(&json!({}))
            .send()
            .await?;
        let status = response.status();
        // 422 ORDER_ALREADY_CAPTURED (an earlier, cut-off try) or any other
        // refusal: PayPal's order as it stands decides.
        if status == reqwest::StatusCode::UNPROCESSABLE_ENTITY {
            let body = response.text().await.unwrap_or_default();
            tracing::warn!(
                status = status.as_u16(),
                already_captured = body.contains("ORDER_ALREADY_CAPTURED"),
                "paypal refused a capture; reading the order"
            );
            return self
                .read_order(id)
                .await?
                .ok_or(PayPalApiError::Unexpected("order vanished"));
        }
        if !status.is_success() {
            return Err(PayPalApiError::Status(status.as_u16()));
        }
        facts(response.json().await?)
    }

    async fn verify_webhook(
        &self,
        signature: &WebhookSignature,
        body: &str,
    ) -> Result<bool, PayPalApiError> {
        PayPalApi::verify_webhook(self, signature, body).await
    }
}
