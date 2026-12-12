//! PayPal's REST API over HTTP: OAuth client credentials, Subscriptions and
//! webhook signature verification.

use std::num::NonZeroU64;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use quewd_service_urls::PayPalApiUrl;
use serde::Deserialize;
use serde_json::json;

use crate::domain::paypal_subscriptions::{PayPalStatus, PayPalSubscriptionFacts};
use crate::service::paypal_billing::{
    CreatedSubscription, NewSubscription, PayPalApi, WebhookSignature,
};

mod orders;
#[cfg(test)]
mod test;

/// Every PayPal call gives up after this.
const TIMEOUT: Duration = Duration::from_secs(15);
/// Refresh the access token this long before PayPal says it expires.
const TOKEN_MARGIN: Duration = Duration::from_secs(60);
/// The buyer sees this name on PayPal's approval page.
const BRAND_NAME: &str = "Quewd";
/// PayPal's approval pages; any other host in an approve link is refused.
const APPROVAL_HOSTS: [&str; 2] = ["www.paypal.com", "www.sandbox.paypal.com"];

/// `GET /v1/billing/subscriptions/{id}/transactions`.
#[derive(Debug, Deserialize)]
struct TransactionsResponse {
    #[serde(default)]
    transactions: Vec<Transaction>,
}

/// One payment of a subscription; its id is the sale id refunds take.
#[derive(Debug, Deserialize)]
struct Transaction {
    id: String,
    status: String,
}

/// A PayPal API failure.
#[derive(Debug, thiserror::Error)]
pub enum PayPalApiError {
    /// PayPal was unreachable or the response could not be read.
    #[error("paypal request failed")]
    Http(#[from] reqwest::Error),
    /// PayPal answered with an error status.
    #[error("paypal answered {0}")]
    Status(u16),
    /// PayPal answered something we cannot use.
    #[error("unexpected paypal response: {0}")]
    Unexpected(&'static str),
}

/// App credentials for PayPal's REST API.
#[derive(Clone)]
pub struct PayPalCredentials {
    /// The REST app's client id.
    pub client_id: String,
    /// The REST app's secret.
    pub client_secret: String,
    /// The webhook id PayPal signs our webhook events for.
    pub webhook_id: String,
}

impl std::fmt::Debug for PayPalCredentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PayPalCredentials")
            .field("client_id", &"<redacted>")
            .field("client_secret", &"<redacted>")
            .field("webhook_id", &self.webhook_id)
            .finish()
    }
}

/// PayPal over HTTP. Clones share the client and the access token.
#[derive(Clone)]
pub struct HttpPayPalApi {
    client: reqwest::Client,
    base: String,
    credentials: PayPalCredentials,
    token: std::sync::Arc<Mutex<Option<(String, Instant)>>>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
}

#[derive(Deserialize)]
struct Link {
    rel: String,
    href: String,
}

#[derive(Deserialize)]
struct SubscriptionResponse {
    id: String,
    plan_id: Option<String>,
    custom_id: Option<String>,
    status: Option<String>,
    start_time: Option<DateTime<Utc>>,
    /// Units billed, as a decimal string; absent means 1.
    quantity: Option<String>,
    billing_info: Option<BillingInfo>,
    #[serde(default)]
    links: Vec<Link>,
}

#[derive(Deserialize)]
struct ReviseResponse {
    #[serde(default)]
    links: Vec<Link>,
}

#[derive(Deserialize)]
struct BillingInfo {
    next_billing_time: Option<DateTime<Utc>>,
}

#[derive(Deserialize)]
struct VerifyResponse {
    verification_status: String,
}

/// The approval link of a created subscription, only on PayPal's own hosts.
fn approve_url(links: &[Link]) -> Result<String, PayPalApiError> {
    let href = links
        .iter()
        .find(|link| link.rel == "approve")
        .map(|link| link.href.as_str())
        .ok_or(PayPalApiError::Unexpected("no approve link"))?;
    checked_approve_url(href)
}

fn checked_approve_url(href: &str) -> Result<String, PayPalApiError> {
    let url = url::Url::parse(href).map_err(|_| PayPalApiError::Unexpected("bad approve link"))?;
    if url.scheme() != "https"
        || !url
            .host_str()
            .is_some_and(|host| APPROVAL_HOSTS.contains(&host))
    {
        return Err(PayPalApiError::Unexpected("approve link not on paypal"));
    }
    Ok(href.to_owned())
}

fn facts(response: SubscriptionResponse) -> Result<PayPalSubscriptionFacts, PayPalApiError> {
    Ok(PayPalSubscriptionFacts {
        plan_id: response
            .plan_id
            .ok_or(PayPalApiError::Unexpected("no plan_id"))?,
        custom_id: response.custom_id,
        status: response
            .status
            .as_deref()
            .and_then(PayPalStatus::parse)
            .ok_or(PayPalApiError::Unexpected("unknown status"))?,
        start_time: response.start_time,
        quantity: match response.quantity.as_deref() {
            None => 1,
            Some(quantity) => quantity
                .parse()
                .map_err(|_| PayPalApiError::Unexpected("bad quantity"))?,
        },
        next_billing_time: response
            .billing_info
            .and_then(|info| info.next_billing_time),
        id: response.id,
    })
}

/// `PAYPAL-REQUEST-ID` must be at most 108 characters; ours are uuids.
fn trace_headers() -> reqwest::header::HeaderMap {
    let mut headers = reqwest::header::HeaderMap::new();
    quewd_tower_layers::inject_trace_headers(&mut headers);
    headers
}

impl HttpPayPalApi {
    /// PayPal at its configured host (sandbox outside prod).
    pub fn new(credentials: PayPalCredentials) -> anyhow::Result<Self> {
        let base = PayPalApiUrl::new()?.to_string();
        Self::with_base(credentials, base)
    }

    /// PayPal at `base`, for tests.
    pub fn with_base(credentials: PayPalCredentials, base: String) -> anyhow::Result<Self> {
        Ok(Self {
            client: reqwest::Client::builder().timeout(TIMEOUT).build()?,
            base: base.trim_end_matches('/').to_owned(),
            credentials,
            token: std::sync::Arc::new(Mutex::new(None)),
        })
    }

    async fn access_token(&self) -> Result<String, PayPalApiError> {
        if let Ok(cached) = self.token.lock()
            && let Some((token, expires)) = cached.as_ref()
            && Instant::now() + TOKEN_MARGIN < *expires
        {
            return Ok(token.clone());
        }
        let response = self
            .client
            .post(format!("{}/v1/oauth2/token", self.base))
            .headers(trace_headers())
            .basic_auth(
                &self.credentials.client_id,
                Some(&self.credentials.client_secret),
            )
            .form(&[("grant_type", "client_credentials")])
            .send()
            .await?;
        if !response.status().is_success() {
            return Err(PayPalApiError::Status(response.status().as_u16()));
        }
        let token: TokenResponse = response.json().await?;
        if let Ok(mut cached) = self.token.lock() {
            *cached = Some((
                token.access_token.clone(),
                Instant::now() + Duration::from_secs(token.expires_in),
            ));
        }
        Ok(token.access_token)
    }

    async fn request(
        &self,
        method: reqwest::Method,
        path: &str,
    ) -> Result<reqwest::RequestBuilder, PayPalApiError> {
        Ok(self
            .client
            .request(method, format!("{}{path}", self.base))
            .headers(trace_headers())
            .bearer_auth(self.access_token().await?))
    }
}

impl PayPalApi for HttpPayPalApi {
    type Error = PayPalApiError;

    #[tracing::instrument(name = "paypal.create_subscription", skip_all, fields(subscription_id = tracing::field::Empty), err)]
    async fn create_subscription(
        &self,
        request: &NewSubscription,
    ) -> Result<CreatedSubscription, PayPalApiError> {
        let mut body = json!({
            "plan_id": request.plan_id,
            "custom_id": request.custom_id,
            "application_context": {
                "brand_name": BRAND_NAME,
                "user_action": "SUBSCRIBE_NOW",
                "shipping_preference": "NO_SHIPPING",
                "return_url": request.return_url,
                "cancel_url": request.cancel_url,
            },
        });
        // A quantity is only accepted by plans that sell seats.
        if request.quantity.get() > 1 {
            body["quantity"] = json!(request.quantity.get().to_string());
        }
        let response = self
            .request(reqwest::Method::POST, "/v1/billing/subscriptions")
            .await?
            .header("PayPal-Request-Id", &request.request_id)
            .header("Prefer", "return=representation")
            .json(&body)
            .send()
            .await?;
        if !response.status().is_success() {
            return Err(PayPalApiError::Status(response.status().as_u16()));
        }
        let created: SubscriptionResponse = response.json().await?;
        tracing::Span::current().record("subscription_id", created.id.as_str());
        Ok(CreatedSubscription {
            approve_url: approve_url(&created.links)?,
            id: created.id,
        })
    }

    #[tracing::instrument(name = "paypal.get_subscription", skip_all, fields(subscription_id = %id), err)]
    async fn subscription(
        &self,
        id: &str,
    ) -> Result<Option<PayPalSubscriptionFacts>, PayPalApiError> {
        let response = self
            .request(
                reqwest::Method::GET,
                &format!("/v1/billing/subscriptions/{}", urlencoding::encode(id)),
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

    #[tracing::instrument(name = "paypal.cancel_subscription", skip_all, fields(subscription_id = %id), err)]
    async fn cancel(&self, id: &str) -> Result<(), PayPalApiError> {
        let response = self
            .request(
                reqwest::Method::POST,
                &format!(
                    "/v1/billing/subscriptions/{}/cancel",
                    urlencoding::encode(id)
                ),
            )
            .await?
            .json(&json!({ "reason": "Cancelled in Quewd settings" }))
            .send()
            .await?;
        // 422 SUBSCRIPTION_STATUS_INVALID: already cancelled.
        if response.status().is_success()
            || response.status() == reqwest::StatusCode::UNPROCESSABLE_ENTITY
        {
            return Ok(());
        }
        Err(PayPalApiError::Status(response.status().as_u16()))
    }

    #[tracing::instrument(name = "paypal.refund_subscription_payments", skip_all, fields(subscription_id = %id, refunded = tracing::field::Empty), err)]
    async fn refund_payments(&self, id: &str) -> Result<usize, PayPalApiError> {
        let now = Utc::now();
        let response = self
            .request(
                reqwest::Method::GET,
                &format!(
                    "/v1/billing/subscriptions/{}/transactions",
                    urlencoding::encode(id)
                ),
            )
            .await?
            .query(&[
                (
                    "start_time",
                    (now - chrono::Duration::days(400))
                        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
                ),
                (
                    "end_time",
                    (now + chrono::Duration::days(1))
                        .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
                ),
            ])
            .send()
            .await?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(0);
        }
        if !response.status().is_success() {
            return Err(PayPalApiError::Status(response.status().as_u16()));
        }
        let listed: TransactionsResponse = response.json().await?;
        let mut refunded = 0;
        for transaction in listed
            .transactions
            .iter()
            .filter(|t| t.status == "COMPLETED")
        {
            // An empty body refunds the whole sale.
            let response = self
                .request(
                    reqwest::Method::POST,
                    &format!(
                        "/v1/payments/sale/{}/refund",
                        urlencoding::encode(&transaction.id)
                    ),
                )
                .await?
                .header("PayPal-Request-Id", format!("refund-{}", transaction.id))
                .json(&json!({}))
                .send()
                .await?;
            let status = response.status();
            if !status.is_success() {
                // Already refunded (an earlier, cut-off try): nothing left to
                // give back. Any other refusal is an error, retried later.
                let body = response.text().await.unwrap_or_default();
                if body.contains("TRANSACTION_ALREADY_REFUNDED") {
                    continue;
                }
                tracing::warn!(sale_id = %transaction.id, status = status.as_u16(), body = %body, "paypal refused a refund");
                return Err(PayPalApiError::Status(status.as_u16()));
            }
            // PayPal's refund record (no payer details), for the audit trail.
            let refund: serde_json::Value = response.json().await.unwrap_or_default();
            tracing::info!(
                sale_id = %transaction.id,
                refund_id = %refund["id"].as_str().unwrap_or_default(),
                state = %refund["state"].as_str().unwrap_or_default(),
                amount = %refund["amount"]["total"].as_str().unwrap_or_default(),
                currency = %refund["amount"]["currency"].as_str().unwrap_or_default(),
                "paypal refunded a sale"
            );
            refunded += 1;
        }
        tracing::Span::current().record("refunded", refunded);
        Ok(refunded)
    }

    #[tracing::instrument(name = "paypal.revise_subscription", skip_all, fields(subscription_id = %id, quantity = quantity.get()), err)]
    async fn revise_quantity(
        &self,
        id: &str,
        quantity: NonZeroU64,
        return_url: &str,
        cancel_url: &str,
    ) -> Result<Option<String>, PayPalApiError> {
        let response = self
            .request(
                reqwest::Method::POST,
                &format!(
                    "/v1/billing/subscriptions/{}/revise",
                    urlencoding::encode(id)
                ),
            )
            .await?
            .json(&json!({
                "quantity": quantity.get().to_string(),
                "application_context": {
                    "brand_name": BRAND_NAME,
                    "shipping_preference": "NO_SHIPPING",
                    "return_url": return_url,
                    "cancel_url": cancel_url,
                },
            }))
            .send()
            .await?;
        if !response.status().is_success() {
            return Err(PayPalApiError::Status(response.status().as_u16()));
        }
        let revised: ReviseResponse = response.json().await?;
        revised
            .links
            .iter()
            .find(|link| link.rel == "approve")
            .map(|link| checked_approve_url(&link.href))
            .transpose()
    }

    #[tracing::instrument(name = "paypal.verify_webhook", skip_all, err)]
    async fn verify_webhook(
        &self,
        signature: &WebhookSignature,
        body: &str,
    ) -> Result<bool, PayPalApiError> {
        let event: serde_json::Value = match serde_json::from_str(body) {
            Ok(event) => event,
            Err(_) => return Ok(false),
        };
        let response = self
            .request(
                reqwest::Method::POST,
                "/v1/notifications/verify-webhook-signature",
            )
            .await?
            .json(&json!({
                "auth_algo": signature.auth_algo,
                "cert_url": signature.cert_url,
                "transmission_id": signature.transmission_id,
                "transmission_sig": signature.transmission_sig,
                "transmission_time": signature.transmission_time,
                "webhook_id": self.credentials.webhook_id,
                "webhook_event": event,
            }))
            .send()
            .await?;
        // PayPal answers a malformed or forged transmission with 400 or 422:
        // a failed verification. Any other status (401 from bad or expired
        // credentials) is an outage, so PayPal retries the webhook.
        if matches!(
            response.status(),
            reqwest::StatusCode::BAD_REQUEST | reqwest::StatusCode::UNPROCESSABLE_ENTITY
        ) {
            return Ok(false);
        }
        if !response.status().is_success() {
            return Err(PayPalApiError::Status(response.status().as_u16()));
        }
        let verified: VerifyResponse = response.json().await?;
        Ok(verified.verification_status == "SUCCESS")
    }
}
