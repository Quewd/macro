//! Postgres [`AppWebhookStore`]: endpoints in `app_webhook_endpoints`, their
//! signing secrets AES-256-GCM encrypted with the credential key native
//! servers use and bound to their row's id; verified deliveries in `app_webhook_deliveries`.

use aes_gcm::{
    Aes256Gcm,
    aead::{Aead, AeadCore, KeyInit, OsRng, Payload},
};
use quewd_user_id::cowlike::CowLike;
use quewd_user_id::user_id::QuewdUserIdStr;
use quewd_uuid::Uuid;
use rootcause::Report;
use sqlx::PgPool;

use crate::domain::app_webhooks::{
    AppWebhookStore, DELIVERY_RETENTION_DAYS, PendingDelivery, PushedEvent, WebhookEndpoint,
};
use crate::outbound::native::models::AesKey;

#[cfg(test)]
mod test;

const NONCE_LEN: usize = 12;

/// See the module docs.
#[derive(Clone)]
pub struct PgAppWebhookStore {
    pool: PgPool,
    key: AesKey,
}

impl PgAppWebhookStore {
    /// Over `pool`, sealing secrets with `key`.
    pub fn new(pool: PgPool, key: AesKey) -> Self {
        Self { pool, key }
    }

    /// `secret` sealed for endpoint `id` only: opening it as another row's
    /// fails.
    fn seal(&self, id: Uuid, secret: &str) -> Result<Vec<u8>, Report> {
        let cipher = Aes256Gcm::new(self.key.as_bytes().into());
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let sealed = cipher
            .encrypt(
                &nonce,
                Payload {
                    msg: secret.as_bytes(),
                    aad: id.as_bytes(),
                },
            )
            .map_err(|_| rootcause::report!("sealing a webhook secret failed"))?;
        let mut out = Vec::with_capacity(NONCE_LEN + sealed.len());
        out.extend_from_slice(&nonce);
        out.extend(sealed);
        Ok(out)
    }

    fn open(&self, id: Uuid, data: &[u8]) -> Result<Option<String>, Report> {
        if data.is_empty() {
            return Ok(None);
        }
        if data.len() <= NONCE_LEN {
            return Err(rootcause::report!("a webhook secret is too short to open"));
        }
        let (nonce, sealed) = data.split_at(NONCE_LEN);
        let nonce: &[u8; NONCE_LEN] = nonce
            .try_into()
            .map_err(|_| rootcause::report!("a webhook secret has a bad nonce"))?;
        let cipher = Aes256Gcm::new(self.key.as_bytes().into());
        let plain = cipher
            .decrypt(
                nonce.into(),
                Payload {
                    msg: sealed,
                    aad: id.as_bytes(),
                },
            )
            .map_err(|_| rootcause::report!("opening a webhook secret failed"))?;
        String::from_utf8(plain)
            .map(Some)
            .map_err(|_| rootcause::report!("a webhook secret is not text"))
    }
}

fn owner(value: &str) -> Result<QuewdUserIdStr<'static>, Report> {
    QuewdUserIdStr::parse_from_str(value)
        .map(CowLike::into_owned)
        .map_err(|_| rootcause::report!("a webhook endpoint's owner is not a user id"))
}

impl AppWebhookStore for PgAppWebhookStore {
    async fn registered(&self, owner: &QuewdUserIdStr<'static>, app: &str) -> Result<bool, Report> {
        Ok(sqlx::query_scalar!(
            r#"SELECT 1 AS "one!" FROM app_webhook_endpoints WHERE owner = $1 AND app = $2"#,
            owner.as_ref(),
            app,
        )
        .fetch_optional(&self.pool)
        .await?
        .is_some())
    }

    async fn reserve(&self, endpoint: &WebhookEndpoint) -> Result<bool, Report> {
        let inserted = sqlx::query!(
            r#"
            INSERT INTO app_webhook_endpoints (id, owner, app)
            VALUES ($1, $2, $3)
            ON CONFLICT (owner, app) DO NOTHING
            "#,
            endpoint.id,
            endpoint.owner.as_ref(),
            endpoint.app,
        )
        .execute(&self.pool)
        .await?
        .rows_affected();
        Ok(inserted == 1)
    }

    async fn complete(
        &self,
        endpoint: &WebhookEndpoint,
        vendor_endpoint_id: Option<&str>,
    ) -> Result<(), Report> {
        let secret = match &endpoint.secret {
            Some(secret) => self.seal(endpoint.id, secret)?,
            None => Vec::new(),
        };
        sqlx::query!(
            r#"
            UPDATE app_webhook_endpoints SET vendor_endpoint_id = $2, secret = $3
            WHERE id = $1
            "#,
            endpoint.id,
            vendor_endpoint_id,
            secret,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn endpoints(&self) -> Result<Vec<(WebhookEndpoint, Option<String>)>, Report> {
        let rows = sqlx::query!(
            "SELECT id, owner, app, vendor_endpoint_id, secret FROM app_webhook_endpoints ORDER BY id"
        )
        .fetch_all(&self.pool)
        .await?;
        let mut endpoints = Vec::with_capacity(rows.len());
        for row in rows {
            let Ok(owner) = owner(&row.owner) else {
                tracing::warn!(id = %row.id, "a webhook endpoint's owner is not a user id");
                continue;
            };
            let secret = self.open(row.id, &row.secret).unwrap_or_else(|error| {
                tracing::warn!(id = %row.id, error = ?error, "a webhook secret could not be opened");
                None
            });
            endpoints.push((
                WebhookEndpoint {
                    id: row.id,
                    owner,
                    app: row.app,
                    secret,
                },
                row.vendor_endpoint_id,
            ));
        }
        Ok(endpoints)
    }

    async fn remove(&self, id: Uuid) -> Result<(), Report> {
        sqlx::query!("DELETE FROM app_webhook_endpoints WHERE id = $1", id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    async fn find(&self, id: Uuid) -> Result<Option<WebhookEndpoint>, Report> {
        let Some(row) = sqlx::query!(
            "SELECT owner, app, secret FROM app_webhook_endpoints WHERE id = $1",
            id,
        )
        .fetch_optional(&self.pool)
        .await?
        else {
            return Ok(None);
        };
        Ok(Some(WebhookEndpoint {
            id,
            owner: owner(&row.owner)?,
            app: row.app,
            secret: self.open(id, &row.secret)?,
        }))
    }

    async fn receive(&self, endpoint_id: Uuid, event: &PushedEvent) -> Result<bool, Report> {
        let inserted = sqlx::query!(
            r#"
            INSERT INTO app_webhook_deliveries
                (endpoint_id, delivery_id, event_id, kind, item_id, title, updated_at, payload)
            VALUES ($1, $2, $8, $3, $4, $5, $6, $7)
            ON CONFLICT (endpoint_id, delivery_id) DO NOTHING
            "#,
            endpoint_id,
            event.delivery_id,
            event.kind,
            event.item_id,
            event.title,
            event.updated_at,
            event.payload,
            quewd_uuid::generate_uuid_v7(),
        )
        .execute(&self.pool)
        .await?
        .rows_affected();
        Ok(inserted == 1)
    }

    async fn pending(&self, limit: i64) -> Result<Vec<PendingDelivery>, Report> {
        let rows = sqlx::query!(
            r#"
            SELECT d.endpoint_id, d.event_id, d.delivery_id, d.kind, d.item_id, d.title, d.updated_at,
                   d.payload, e.owner, e.app
            FROM app_webhook_deliveries d
            JOIN app_webhook_endpoints e ON e.id = d.endpoint_id
            WHERE d.admitted_at IS NULL AND d.next_attempt_at <= NOW()
            ORDER BY d.next_attempt_at
            LIMIT $1
            "#,
            limit,
        )
        .fetch_all(&self.pool)
        .await?;
        let mut pending = Vec::with_capacity(rows.len());
        for row in rows {
            // One unreadable row must not stop the others; it backs off.
            let Ok(owner) = owner(&row.owner) else {
                tracing::warn!(endpoint_id = %row.endpoint_id, "a delivery's owner is not a user id");
                self.failed(row.endpoint_id, &row.delivery_id).await?;
                continue;
            };
            pending.push(PendingDelivery {
                endpoint_id: row.endpoint_id,
                event_id: row.event_id,
                owner,
                app: row.app,
                event: PushedEvent {
                    delivery_id: row.delivery_id,
                    kind: row.kind,
                    item_id: row.item_id,
                    title: row.title,
                    updated_at: row.updated_at,
                    payload: row.payload,
                },
            });
        }
        Ok(pending)
    }

    async fn admitted(&self, endpoint_id: Uuid, delivery_id: &str) -> Result<(), Report> {
        sqlx::query!(
            r#"
            UPDATE app_webhook_deliveries SET admitted_at = NOW()
            WHERE endpoint_id = $1 AND delivery_id = $2
            "#,
            endpoint_id,
            delivery_id,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn failed(&self, endpoint_id: Uuid, delivery_id: &str) -> Result<(), Report> {
        // 10 s, doubling, at most an hour between tries.
        sqlx::query!(
            r#"
            UPDATE app_webhook_deliveries
            SET attempts = attempts + 1,
                next_attempt_at = NOW() + make_interval(secs => LEAST(3600, 10 * POWER(2, LEAST(attempts, 12))))
            WHERE endpoint_id = $1 AND delivery_id = $2
            "#,
            endpoint_id,
            delivery_id,
        )
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn purge(&self) -> Result<u64, Report> {
        Ok(sqlx::query!(
            "DELETE FROM app_webhook_deliveries WHERE received_at < NOW() - make_interval(days => $1)",
            DELIVERY_RETENTION_DAYS,
        )
        .execute(&self.pool)
        .await?
        .rows_affected())
    }
}
