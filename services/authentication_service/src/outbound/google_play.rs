//! Google Play Billing: purchases read back from the Play Developer API, and
//! Real-time Developer Notifications pushed through Pub/Sub.
//!
//! Nothing the app or a push says about a purchase is believed. The app sends
//! a purchase token; the push names one. The facts are read from Google with
//! the service account. The push itself is accepted only with Google's own
//! OIDC token for our audience and push service account.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use chrono::{DateTime, TimeZone, Utc};
use quewd_service_urls::{GoogleOauthCertsUrl, GoogleOauthTokenUrl, GooglePlayApiUrl};
use serde::Deserialize;

use crate::domain::store_purchases::{Environment, Platform, PurchaseFacts, StoreState};

#[cfg(test)]
mod test;

const TIMEOUT: Duration = Duration::from_secs(15);
const TOKEN_MARGIN: Duration = Duration::from_secs(60);
const KEYS_TTL: Duration = Duration::from_secs(3600);
const SCOPE: &str = "https://www.googleapis.com/auth/androidpublisher";
const ISSUERS: [&str; 2] = ["https://accounts.google.com", "accounts.google.com"];

/// A Google Play failure.
#[derive(Debug, thiserror::Error)]
pub enum GooglePlayError {
    /// Unreachable, or the response could not be read.
    #[error("google play request failed")]
    Http(#[from] reqwest::Error),
    /// Google answered with an error status.
    #[error("google play answered {0}")]
    Status(u16),
    /// Google answered something we cannot use.
    #[error("unexpected google play response: {0}")]
    Unexpected(&'static str),
    /// Our service account key is unusable.
    #[error("google service account key is unusable")]
    ServiceAccount,
    /// The push token is not Google's for us.
    #[error("push token refused")]
    PushRefused,
}

/// The service account key file's fields we use.
#[derive(Clone, Deserialize)]
pub struct ServiceAccount {
    /// The account's email, the JWT issuer.
    pub client_email: String,
    /// The PEM private key.
    pub private_key: String,
}

impl std::fmt::Debug for ServiceAccount {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ServiceAccount")
            .field("client_email", &self.client_email)
            .field("private_key", &"<redacted>")
            .finish()
    }
}

/// What Google Play needs to know about us.
#[derive(Debug, Clone)]
pub struct GooglePlayConfig {
    /// `com.quewd.mobile`.
    pub package_name: String,
    /// Reads purchases and acknowledges them.
    pub service_account: ServiceAccount,
    /// The audience the Pub/Sub push subscription's OIDC token names.
    pub push_audience: String,
    /// The push subscription's service account email.
    pub push_email: String,
}

/// Google's signing keys and when they were fetched.
type CachedKeys = Option<(Vec<Jwk>, Instant)>;

/// Google Play over HTTP. Clones share the client and the access token.
#[derive(Clone)]
pub struct GooglePlay {
    client: reqwest::Client,
    api: String,
    token_url: String,
    certs_url: String,
    config: GooglePlayConfig,
    token: std::sync::Arc<Mutex<Option<(String, Instant)>>>,
    keys: std::sync::Arc<Mutex<CachedKeys>>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
}

#[derive(Debug, Clone, Deserialize)]
struct Jwk {
    kid: String,
    n: String,
    e: String,
}

#[derive(Deserialize)]
struct Jwks {
    keys: Vec<Jwk>,
}

#[derive(Debug, Deserialize)]
struct PushClaims {
    email: Option<String>,
    email_verified: Option<bool>,
}

impl GooglePlay {
    /// Google Play at its hosts.
    pub fn new(config: GooglePlayConfig) -> anyhow::Result<Self> {
        Self::with_urls(
            config,
            GooglePlayApiUrl::new()?.to_string(),
            GoogleOauthTokenUrl::new()?.to_string(),
            GoogleOauthCertsUrl::new()?.to_string(),
        )
    }

    /// Google Play at the given hosts, for tests.
    pub fn with_urls(
        config: GooglePlayConfig,
        api: String,
        token_url: String,
        certs_url: String,
    ) -> anyhow::Result<Self> {
        Ok(Self {
            client: reqwest::Client::builder().timeout(TIMEOUT).build()?,
            api: api.trim_end_matches('/').to_owned(),
            token_url,
            certs_url,
            config,
            token: Default::default(),
            keys: Default::default(),
        })
    }

    /// The Play package this client reads purchases of.
    pub fn package_name(&self) -> &str {
        &self.config.package_name
    }

    async fn access_token(&self) -> Result<String, GooglePlayError> {
        if let Ok(cached) = self.token.lock()
            && let Some((token, expires)) = cached.as_ref()
            && Instant::now() + TOKEN_MARGIN < *expires
        {
            return Ok(token.clone());
        }
        let now = Utc::now().timestamp();
        let claims = serde_json::json!({
            "iss": self.config.service_account.client_email,
            "scope": SCOPE,
            "aud": self.token_url,
            "iat": now,
            "exp": now + 3000,
        });
        let key = jsonwebtoken::EncodingKey::from_rsa_pem(
            self.config.service_account.private_key.as_bytes(),
        )
        .map_err(|_| GooglePlayError::ServiceAccount)?;
        let assertion = jsonwebtoken::encode(
            &jsonwebtoken::Header::new(jsonwebtoken::Algorithm::RS256),
            &claims,
            &key,
        )
        .map_err(|_| GooglePlayError::ServiceAccount)?;
        let response = self
            .client
            .post(&self.token_url)
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", assertion.as_str()),
            ])
            .send()
            .await?;
        if !response.status().is_success() {
            return Err(GooglePlayError::Status(response.status().as_u16()));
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

    async fn call(
        &self,
        method: reqwest::Method,
        path: &str,
    ) -> Result<reqwest::Response, GooglePlayError> {
        let package = &self.config.package_name;
        let response = self
            .client
            .request(
                method,
                format!("{}/applications/{package}/purchases/{path}", self.api),
            )
            .bearer_auth(self.access_token().await?)
            .send()
            .await?;
        if !response.status().is_success() {
            return Err(GooglePlayError::Status(response.status().as_u16()));
        }
        Ok(response)
    }

    /// A subscription, read from Google by its purchase token.
    #[tracing::instrument(name = "google_play.subscription", skip_all, err)]
    pub async fn subscription(
        &self,
        purchase_token: &str,
        now: DateTime<Utc>,
    ) -> Result<PurchaseFacts, GooglePlayError> {
        let body = self
            .call(
                reqwest::Method::GET,
                &format!(
                    "subscriptionsv2/tokens/{}",
                    urlencoding::encode(purchase_token)
                ),
            )
            .await?
            .text()
            .await?;
        subscription_facts(&body, purchase_token, now)
    }

    /// A one-time product (a credit pack), read from Google.
    #[tracing::instrument(name = "google_play.product", skip_all, err)]
    pub async fn product(
        &self,
        product_id: &str,
        purchase_token: &str,
        now: DateTime<Utc>,
    ) -> Result<PurchaseFacts, GooglePlayError> {
        let body = self
            .call(
                reqwest::Method::GET,
                &format!(
                    "products/{}/tokens/{}",
                    urlencoding::encode(product_id),
                    urlencoding::encode(purchase_token)
                ),
            )
            .await?
            .text()
            .await?;
        product_facts(&body, product_id, purchase_token, now)
    }

    /// Acknowledges a subscription so Google does not refund it after 3 days.
    #[tracing::instrument(name = "google_play.acknowledge_subscription", skip_all, err)]
    pub async fn acknowledge_subscription(
        &self,
        product_id: &str,
        purchase_token: &str,
    ) -> Result<(), GooglePlayError> {
        self.call(
            reqwest::Method::POST,
            &format!(
                "subscriptions/{}/tokens/{}:acknowledge",
                urlencoding::encode(product_id),
                urlencoding::encode(purchase_token)
            ),
        )
        .await?;
        Ok(())
    }

    /// Consumes a pack so it can be bought again (this also acknowledges it).
    #[tracing::instrument(name = "google_play.consume_product", skip_all, err)]
    pub async fn consume_product(
        &self,
        product_id: &str,
        purchase_token: &str,
    ) -> Result<(), GooglePlayError> {
        self.call(
            reqwest::Method::POST,
            &format!(
                "products/{}/tokens/{}:consume",
                urlencoding::encode(product_id),
                urlencoding::encode(purchase_token)
            ),
        )
        .await?;
        Ok(())
    }

    async fn signing_keys(&self, kid: &str) -> Result<Jwk, GooglePlayError> {
        if let Ok(cached) = self.keys.lock()
            && let Some((keys, fetched)) = cached.as_ref()
            && fetched.elapsed() < KEYS_TTL
            && let Some(key) = keys.iter().find(|key| key.kid == kid)
        {
            return Ok(key.clone());
        }
        let response = self.client.get(&self.certs_url).send().await?;
        if !response.status().is_success() {
            return Err(GooglePlayError::Status(response.status().as_u16()));
        }
        let keys: Jwks = response.json().await?;
        let found = keys.keys.iter().find(|key| key.kid == kid).cloned();
        if let Ok(mut cached) = self.keys.lock() {
            *cached = Some((keys.keys, Instant::now()));
        }
        found.ok_or(GooglePlayError::PushRefused)
    }

    /// Whether the `Authorization` header of a Pub/Sub push is Google's OIDC
    /// token for our audience, minted for our push service account.
    pub async fn verify_push(&self, authorization: &str) -> Result<(), GooglePlayError> {
        let token = authorization
            .strip_prefix("Bearer ")
            .ok_or(GooglePlayError::PushRefused)?;
        let header =
            jsonwebtoken::decode_header(token).map_err(|_| GooglePlayError::PushRefused)?;
        let kid = header.kid.ok_or(GooglePlayError::PushRefused)?;
        let jwk = self.signing_keys(&kid).await?;
        let key = jsonwebtoken::DecodingKey::from_rsa_components(&jwk.n, &jwk.e)
            .map_err(|_| GooglePlayError::PushRefused)?;
        let mut validation = jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::RS256);
        validation.set_audience(&[&self.config.push_audience]);
        validation.set_issuer(&ISSUERS);
        let claims = jsonwebtoken::decode::<PushClaims>(token, &key, &validation)
            .map_err(|_| GooglePlayError::PushRefused)?
            .claims;
        if claims.email_verified == Some(true)
            && claims.email.as_deref() == Some(self.config.push_email.as_str())
        {
            Ok(())
        } else {
            Err(GooglePlayError::PushRefused)
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubscriptionV2 {
    #[serde(default)]
    line_items: Vec<LineItem>,
    subscription_state: String,
    latest_order_id: Option<String>,
    external_account_identifiers: Option<ExternalIds>,
    test_purchase: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LineItem {
    product_id: String,
    expiry_time: Option<DateTime<Utc>>,
    offer_details: Option<OfferDetails>,
    latest_successful_order_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OfferDetails {
    #[serde(default)]
    offer_tags: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExternalIds {
    obfuscated_external_account_id: Option<String>,
}

/// A `subscriptionsv2.get` response as facts. A cancelled subscription (the
/// buyer turned renewal off) keeps access until its expiry time.
pub fn subscription_facts(
    body: &str,
    purchase_token: &str,
    now: DateTime<Utc>,
) -> Result<PurchaseFacts, GooglePlayError> {
    let purchase: SubscriptionV2 =
        serde_json::from_str(body).map_err(|_| GooglePlayError::Unexpected("subscription"))?;
    let item = purchase
        .line_items
        .first()
        .ok_or(GooglePlayError::Unexpected("no line item"))?;
    let expiry = item.expiry_time;
    let live = expiry.is_none_or(|until| until > now);
    let state = match purchase.subscription_state.as_str() {
        "SUBSCRIPTION_STATE_PENDING" => StoreState::Pending,
        "SUBSCRIPTION_STATE_ACTIVE" | "SUBSCRIPTION_STATE_CANCELED" if live => StoreState::Active,
        "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" if live => StoreState::Grace,
        _ => StoreState::Expired,
    };
    Ok(PurchaseFacts {
        platform: Platform::Google,
        store_ref: purchase_token.to_owned(),
        transaction_id: item
            .latest_successful_order_id
            .clone()
            .or_else(|| purchase.latest_order_id.clone())
            .unwrap_or_else(|| purchase_token.to_owned()),
        product_id: item.product_id.clone(),
        account_token: purchase
            .external_account_identifiers
            .and_then(|ids| ids.obfuscated_external_account_id)
            .map(|id| id.to_lowercase()),
        environment: if purchase.test_purchase.is_some() {
            Environment::Sandbox
        } else {
            Environment::Production
        },
        state,
        // A free-trial offer is tagged by the offer we create in Play Console.
        trial: item
            .offer_details
            .as_ref()
            .is_some_and(|offer| offer.offer_tags.iter().any(|tag| tag == "trial")),
        expires_at: expiry,
        event_at: now,
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProductPurchase {
    purchase_state: i64,
    order_id: Option<String>,
    purchase_type: Option<i64>,
    obfuscated_external_account_id: Option<String>,
}

/// A `products.get` response (a consumable pack) as facts.
pub fn product_facts(
    body: &str,
    product_id: &str,
    purchase_token: &str,
    now: DateTime<Utc>,
) -> Result<PurchaseFacts, GooglePlayError> {
    let purchase: ProductPurchase =
        serde_json::from_str(body).map_err(|_| GooglePlayError::Unexpected("product"))?;
    Ok(PurchaseFacts {
        platform: Platform::Google,
        store_ref: purchase_token.to_owned(),
        transaction_id: purchase
            .order_id
            .unwrap_or_else(|| purchase_token.to_owned()),
        product_id: product_id.to_owned(),
        account_token: purchase
            .obfuscated_external_account_id
            .map(|id| id.to_lowercase()),
        // purchaseType 0 is a licence-tester (test) purchase.
        environment: if purchase.purchase_type == Some(0) {
            Environment::Sandbox
        } else {
            Environment::Production
        },
        state: match purchase.purchase_state {
            0 => StoreState::Active,
            1 => StoreState::Refunded,
            _ => StoreState::Pending,
        },
        trial: false,
        expires_at: None,
        event_at: now,
    })
}

/// What a Real-time Developer Notification names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Rtdn {
    /// A subscription changed: re-read it.
    Subscription {
        /// Its purchase token.
        purchase_token: String,
        /// Its product.
        product_id: String,
    },
    /// A one-time product was bought or cancelled: re-read it.
    OneTime {
        /// Its purchase token.
        purchase_token: String,
        /// Its product.
        product_id: String,
    },
    /// Google took a purchase back (refund, chargeback). The purchase is
    /// forced to refunded after the re-read.
    Voided {
        /// Its purchase token.
        purchase_token: String,
        /// 1 subscription, 2 one-time product.
        product_type: i64,
    },
    /// The test message Play Console sends.
    Test,
    /// Another app's notification, or a kind with no purchase to read:
    /// acknowledged and dropped, since redelivery cannot change it.
    Ignored,
}

/// A parsed Pub/Sub push: its message id, when Google says it happened, and
/// what it names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PushMessage {
    /// Pub/Sub's message id, the notification's idempotency key.
    pub id: String,
    /// When the event happened.
    pub event_at: DateTime<Utc>,
    /// What it names.
    pub rtdn: Rtdn,
}

#[derive(Deserialize)]
struct Push {
    message: PushEnvelope,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PushEnvelope {
    data: String,
    message_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Developer {
    package_name: Option<String>,
    event_time_millis: Option<String>,
    subscription_notification: Option<SubscriptionNotice>,
    one_time_product_notification: Option<OneTimeNotice>,
    voided_purchase_notification: Option<VoidedNotice>,
    test_notification: Option<serde_json::Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SubscriptionNotice {
    purchase_token: String,
    subscription_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OneTimeNotice {
    purchase_token: String,
    sku: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VoidedNotice {
    purchase_token: String,
    product_type: i64,
}

/// Parses a Pub/Sub push body for `package_name`.
pub fn parse_push(body: &[u8], package_name: &str) -> Result<PushMessage, GooglePlayError> {
    use base64::Engine;
    let push: Push =
        serde_json::from_slice(body).map_err(|_| GooglePlayError::Unexpected("push"))?;
    let data = base64::engine::general_purpose::STANDARD
        .decode(push.message.data)
        .map_err(|_| GooglePlayError::Unexpected("push data"))?;
    let notice: Developer =
        serde_json::from_slice(&data).map_err(|_| GooglePlayError::Unexpected("notification"))?;
    let other_app = notice
        .package_name
        .as_deref()
        .is_some_and(|name| name != package_name);
    let event_at = notice
        .event_time_millis
        .as_deref()
        .and_then(|ms| ms.parse::<i64>().ok())
        .and_then(|ms| Utc.timestamp_millis_opt(ms).single())
        .unwrap_or_else(Utc::now);
    let rtdn = if other_app {
        Rtdn::Ignored
    } else if let Some(sub) = notice.subscription_notification {
        Rtdn::Subscription {
            purchase_token: sub.purchase_token,
            product_id: sub.subscription_id,
        }
    } else if let Some(one) = notice.one_time_product_notification {
        Rtdn::OneTime {
            purchase_token: one.purchase_token,
            product_id: one.sku,
        }
    } else if let Some(voided) = notice.voided_purchase_notification {
        Rtdn::Voided {
            purchase_token: voided.purchase_token,
            product_type: voided.product_type,
        }
    } else if notice.test_notification.is_some() {
        Rtdn::Test
    } else {
        Rtdn::Ignored
    };
    Ok(PushMessage {
        id: push.message.message_id,
        event_at,
        rtdn,
    })
}

/// Reads plan lineages back from Google Play; Apple's are not readable here.
#[derive(Clone)]
pub struct PlayReader(pub Option<GooglePlay>);

impl crate::service::store_billing::StoreReader for PlayReader {
    async fn current(
        &self,
        stored: &crate::domain::store_purchases::StoredPurchase,
        now: DateTime<Utc>,
    ) -> Result<Option<PurchaseFacts>, crate::service::store_billing::PortError> {
        use crate::domain::store_purchases::Platform;
        let Some(play) = self
            .0
            .as_ref()
            .filter(|_| stored.platform == Platform::Google)
        else {
            return Ok(None);
        };
        play.subscription(&stored.store_ref, now)
            .await
            .map(Some)
            .map_err(crate::service::store_billing::PortError::new)
    }
}
