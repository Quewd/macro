use crate::{
    AuthServiceClient,
    error::{AuthServiceClientError, GenericErrorResponse},
};

/// One iCloud link's login. Deliberately not Debug: it holds the password.
#[derive(serde::Deserialize)]
pub struct IcloudLoginResponse {
    pub address: String,
    pub password: zeroize::Zeroizing<String>,
}

/// Non-secret, owner-bound result of an iCloud connect attempt.
#[derive(Debug, serde::Deserialize)]
pub struct CompletedIcloudGrant {
    pub grant_id: uuid::Uuid,
    pub generation: i64,
    pub owner: uuid::Uuid,
    pub email: String,
}

impl AuthServiceClient {
    /// The grant an iCloud connect attempt stored.
    pub async fn completed_icloud_grant(
        &self,
        attempt_id: uuid::Uuid,
        owner: uuid::Uuid,
    ) -> Result<CompletedIcloudGrant, AuthServiceClientError> {
        let response = self
            .client
            .get(format!("{}/internal/icloud_grant", self.url))
            .query(&[("attempt_id", attempt_id), ("owner", owner)])
            .send()
            .await
            .map_err(|_| unavailable())?;
        match response.status() {
            reqwest::StatusCode::OK => response.json().await.map_err(|_| unavailable()),
            reqwest::StatusCode::FORBIDDEN => Err(AuthServiceClientError::Forbidden),
            reqwest::StatusCode::NOT_FOUND => Err(AuthServiceClientError::NotFound),
            _ => Err(unavailable()),
        }
    }

    /// The login of one iCloud link at its exact grant and sync generation.
    pub async fn get_icloud_login(
        &self,
        link_id: uuid::Uuid,
        generation: i64,
        sync_generation: i64,
    ) -> Result<IcloudLoginResponse, AuthServiceClientError> {
        let response = self
            .client
            .get(format!("{}/internal/icloud_login", self.url))
            .timeout(std::time::Duration::from_secs(30))
            .query(&[
                ("link_id", link_id.to_string()),
                ("generation", generation.to_string()),
                ("sync_generation", sync_generation.to_string()),
            ])
            .send()
            .await
            .map_err(|_| unavailable())?;
        match response.status() {
            reqwest::StatusCode::OK => response.json().await.map_err(|_| unavailable()),
            reqwest::StatusCode::UNAUTHORIZED => Err(AuthServiceClientError::Unauthorized),
            reqwest::StatusCode::NOT_FOUND => Err(AuthServiceClientError::NotFound),
            _ => Err(unavailable()),
        }
    }

    /// Deletes one released iCloud password version. Done once nothing
    /// binds it, and again harmlessly.
    pub async fn revoke_icloud_grant(
        &self,
        grant_id: uuid::Uuid,
        generation: i64,
        owner: &str,
    ) -> Result<(), AuthServiceClientError> {
        #[derive(serde::Serialize)]
        struct Request<'a> {
            grant_id: uuid::Uuid,
            generation: i64,
            owner: &'a str,
        }
        let response = self
            .client
            .post(format!("{}/internal/revoke_icloud_grant", self.url))
            .timeout(std::time::Duration::from_secs(30))
            .json(&Request {
                grant_id,
                generation,
                owner,
            })
            .send()
            .await
            .map_err(|_| unavailable())?;
        if response.status() == reqwest::StatusCode::NO_CONTENT {
            Ok(())
        } else {
            Err(unavailable())
        }
    }
}

fn unavailable() -> AuthServiceClientError {
    AuthServiceClientError::Generic(GenericErrorResponse {
        message: "iCloud Mail credentials are temporarily unavailable".into(),
    })
}
