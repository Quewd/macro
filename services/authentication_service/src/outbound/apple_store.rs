//! Verifies what Apple signed: StoreKit 2 transactions the app sends, and
//! App Store Server Notifications v2.
//!
//! A JWS is trusted only when its `x5c` chain (leaf, intermediate, root)
//! validates to a pinned Apple root, the leaf and intermediate carry Apple's
//! marker extensions, and the ES256 signature checks with the leaf key. The
//! bundle id must be ours. Nothing in a payload is believed before that.

use chrono::{DateTime, TimeZone, Utc};
use jsonwebtoken::{Algorithm, DecodingKey, Validation};
use openssl::stack::Stack;
use openssl::x509::store::X509StoreBuilder;
use openssl::x509::{X509, X509StoreContext};
use serde::Deserialize;

use crate::domain::store_purchases::{Environment, Platform, PurchaseFacts, StoreState};

#[cfg(test)]
mod test;

/// Apple Root CA - G3, from apple.com/certificateauthority (SHA-256
/// 63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179).
const APPLE_ROOT_CA_G3: &[u8] = include_bytes!("apple_store/AppleRootCA-G3.cer");

/// DER of the OID in an Apple leaf certificate (1.2.840.113635.100.6.11.1).
const LEAF_MARKER: &[u8] = &[0x2A, 0x86, 0x48, 0x86, 0xF7, 0x63, 0x64, 0x06, 0x0B, 0x01];
/// DER of the OID in an Apple intermediate certificate (1.2.840.113635.100.6.2.1).
const INTERMEDIATE_MARKER: &[u8] = &[0x2A, 0x86, 0x48, 0x86, 0xF7, 0x63, 0x64, 0x06, 0x02, 0x01];

/// Why a payload was not trusted.
#[derive(Debug, thiserror::Error)]
pub enum AppleError {
    /// Not a three-part JWS, or its parts are not decodable.
    #[error("not a signed apple payload")]
    Malformed,
    /// The certificate chain does not lead to Apple's root.
    #[error("apple certificate chain is not trusted")]
    UntrustedChain,
    /// The signature does not match the leaf key.
    #[error("apple signature is invalid")]
    BadSignature,
    /// The payload names another app.
    #[error("payload is for another app")]
    WrongBundle,
    /// A field the decision needs is missing or out of range.
    #[error("payload is missing {0}")]
    Missing(&'static str),
    /// OpenSSL failed unexpectedly.
    #[error("certificate handling failed")]
    Openssl(#[from] openssl::error::ErrorStack),
}

/// Verifies Apple's signed payloads for one app.
pub struct AppleVerifier {
    roots: Vec<X509>,
    bundle_id: String,
}

#[derive(Debug, Deserialize)]
struct Header {
    alg: String,
    #[serde(default)]
    x5c: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Transaction {
    original_transaction_id: String,
    transaction_id: String,
    product_id: String,
    bundle_id: String,
    app_account_token: Option<String>,
    environment: String,
    expires_date: Option<i64>,
    revocation_date: Option<i64>,
    offer_type: Option<i64>,
    offer_discount_type: Option<String>,
    signed_date: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Notification {
    notification_type: String,
    subtype: Option<String>,
    #[serde(rename = "notificationUUID")]
    notification_uuid: String,
    data: Option<NotificationData>,
    signed_date: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NotificationData {
    bundle_id: Option<String>,
    signed_transaction_info: Option<String>,
}

fn millis(ms: i64) -> Result<DateTime<Utc>, AppleError> {
    Utc.timestamp_millis_opt(ms)
        .single()
        .ok_or(AppleError::Missing("a valid date"))
}

fn b64(part: &str) -> Result<Vec<u8>, AppleError> {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(part.trim_end_matches('='))
        .map_err(|_| AppleError::Malformed)
}

impl AppleVerifier {
    /// Trusts Apple's real root.
    pub fn new(bundle_id: impl Into<String>) -> Result<Self, AppleError> {
        Ok(Self::with_roots(
            vec![X509::from_der(APPLE_ROOT_CA_G3)?],
            bundle_id,
        ))
    }

    /// Trusts `roots` instead (tests).
    pub fn with_roots(roots: Vec<X509>, bundle_id: impl Into<String>) -> Self {
        Self {
            roots,
            bundle_id: bundle_id.into(),
        }
    }

    /// Checks the chain and signature of `jws` and returns its payload.
    pub fn verify(&self, jws: &str) -> Result<Vec<u8>, AppleError> {
        use base64::Engine;
        let mut parts = jws.split('.');
        let (Some(header), Some(payload), Some(_signature), None) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return Err(AppleError::Malformed);
        };
        let header: Header =
            serde_json::from_slice(&b64(header)?).map_err(|_| AppleError::Malformed)?;
        if header.alg != "ES256" || header.x5c.len() != 3 {
            return Err(AppleError::Malformed);
        }
        let certs = header
            .x5c
            .iter()
            .map(|cert| {
                // x5c is standard (not URL-safe) base64 of DER.
                let der = base64::engine::general_purpose::STANDARD
                    .decode(cert)
                    .map_err(|_| AppleError::Malformed)?;
                Ok(X509::from_der(&der)?)
            })
            .collect::<Result<Vec<X509>, AppleError>>()?;
        let (leaf, intermediate) = (&certs[0], &certs[1]);
        if !contains(&leaf.to_der()?, LEAF_MARKER)
            || !contains(&intermediate.to_der()?, INTERMEDIATE_MARKER)
        {
            return Err(AppleError::UntrustedChain);
        }
        let mut store = X509StoreBuilder::new()?;
        for root in &self.roots {
            store.add_cert(root.clone())?;
        }
        let store = store.build();
        let mut untrusted = Stack::new()?;
        untrusted.push(intermediate.clone())?;
        let trusted =
            X509StoreContext::new()?.init(&store, leaf, &untrusted, |ctx| ctx.verify_cert())?;
        if !trusted {
            return Err(AppleError::UntrustedChain);
        }
        let key = DecodingKey::from_ec_pem(&leaf.public_key()?.public_key_to_pem()?)
            .map_err(|_| AppleError::UntrustedChain)?;
        let mut validation = Validation::new(Algorithm::ES256);
        validation.validate_exp = false;
        validation.required_spec_claims.clear();
        jsonwebtoken::decode::<serde_json::Value>(jws, &key, &validation)
            .map_err(|_| AppleError::BadSignature)?;
        base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(payload.trim_end_matches('='))
            .map_err(|_| AppleError::Malformed)
    }

    /// A StoreKit 2 `signedTransaction` the app sent, as facts.
    pub fn transaction(&self, jws: &str, now: DateTime<Utc>) -> Result<PurchaseFacts, AppleError> {
        let transaction: Transaction =
            serde_json::from_slice(&self.verify(jws)?).map_err(|_| AppleError::Malformed)?;
        self.facts(&transaction, None, now)
    }

    /// A `signedPayload` from App Store Server Notifications v2: its id and
    /// the purchase it names, with the state the notification type implies.
    pub fn notification(
        &self,
        signed_payload: &str,
        now: DateTime<Utc>,
    ) -> Result<(String, PurchaseFacts), AppleError> {
        let notification: Notification = serde_json::from_slice(&self.verify(signed_payload)?)
            .map_err(|_| AppleError::Malformed)?;
        let data = notification.data.ok_or(AppleError::Missing("data"))?;
        if data.bundle_id.as_deref() != Some(self.bundle_id.as_str()) {
            return Err(AppleError::WrongBundle);
        }
        let jws = data
            .signed_transaction_info
            .ok_or(AppleError::Missing("signedTransactionInfo"))?;
        let transaction: Transaction =
            serde_json::from_slice(&self.verify(&jws)?).map_err(|_| AppleError::Malformed)?;
        let forced = state_for(
            &notification.notification_type,
            notification.subtype.as_deref(),
        );
        let mut facts = self.facts(&transaction, forced, now)?;
        facts.event_at = millis(notification.signed_date)?;
        Ok((notification.notification_uuid, facts))
    }

    fn facts(
        &self,
        transaction: &Transaction,
        forced: Option<StoreState>,
        now: DateTime<Utc>,
    ) -> Result<PurchaseFacts, AppleError> {
        if transaction.bundle_id != self.bundle_id {
            return Err(AppleError::WrongBundle);
        }
        let expires_at = transaction.expires_date.map(millis).transpose()?;
        let derived = if transaction.revocation_date.is_some() {
            StoreState::Refunded
        } else if expires_at.is_some_and(|until| until <= now) {
            StoreState::Expired
        } else {
            StoreState::Active
        };
        Ok(PurchaseFacts {
            platform: Platform::Apple,
            store_ref: transaction.original_transaction_id.clone(),
            transaction_id: transaction.transaction_id.clone(),
            product_id: transaction.product_id.clone(),
            account_token: transaction
                .app_account_token
                .as_ref()
                .map(|token| token.to_lowercase()),
            environment: match transaction.environment.as_str() {
                "Production" => Environment::Production,
                _ => Environment::Sandbox,
            },
            state: forced.unwrap_or(derived),
            // offerType 1 is an introductory offer; only a free one is a trial.
            trial: transaction.offer_type == Some(1)
                && transaction.offer_discount_type.as_deref() == Some("FREE_TRIAL"),
            expires_at,
            event_at: millis(transaction.signed_date)?,
        })
    }
}

/// The state a notification type forces, when the transaction alone does not
/// say it. `None` leaves the transaction's own state.
fn state_for(notification_type: &str, subtype: Option<&str>) -> Option<StoreState> {
    match (notification_type, subtype) {
        ("REFUND", _) => Some(StoreState::Refunded),
        ("REVOKE", _) => Some(StoreState::Revoked),
        ("EXPIRED", _) | ("GRACE_PERIOD_EXPIRED", _) => Some(StoreState::Expired),
        ("DID_FAIL_TO_RENEW", Some("GRACE_PERIOD")) => Some(StoreState::Grace),
        _ => None,
    }
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack
        .windows(needle.len())
        .any(|window| window == needle)
}
