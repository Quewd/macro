use std::borrow::Cow;

use crate::{AuthedClient, FusionAuthClient, Result, error::FusionAuthClientError};

#[derive(serde::Serialize, serde::Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct PasswordLoginRequest<'a> {
    /// The application id
    pub application_id: Cow<'a, str>,
    /// The email or username of the user
    pub login_id: Cow<'a, str>,
    /// The password of the user
    pub password: Cow<'a, str>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct PasswordLoginResponse<'a> {
    /// The access token
    pub token: Cow<'a, str>,
    /// The refresh token
    pub refresh_token: Cow<'a, str>,
    /// The user who signed in
    #[serde(default)]
    pub user: Option<PasswordLoginUser<'a>>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
struct PasswordLoginUser<'a> {
    id: Cow<'a, str>,
}

/// A finished password sign-in.
#[derive(Debug, Clone)]
pub struct PasswordSession {
    /// The access token
    pub token: String,
    /// The refresh token
    pub refresh_token: String,
    /// The FusionAuth id of the user who signed in
    pub user_id: Option<String>,
}

/// Performs a password login
/// https://fusionauth.io/docs/apis/login
/// Valid respones: 200, 202, 203, 212, 213, 242, 400, 401, 404, 409, 410, 423, 500, 503, 504
async fn login(
    client: &AuthedClient,
    base_url: &str,
    request: PasswordLoginRequest<'_>,
) -> Result<PasswordSession> {
    let res = client
        .client()
        .post(format!("{}/api/login", base_url))
        .json(&request)
        .send()
        .await
        .map_err(FusionAuthClientError::transport)?;

    let status = res.status();
    match status {
        reqwest::StatusCode::OK => {
            tracing::trace!("passwordless login complete");
            let body = res
                .json::<PasswordLoginResponse>()
                .await
                .map_err(FusionAuthClientError::transport)?;

            Ok(PasswordSession {
                token: body.token.into(),
                refresh_token: body.refresh_token.into(),
                user_id: body.user.map(|user| user.id.into()),
            })
        }
        reqwest::StatusCode::ACCEPTED => {
            let body = res.text().await.map_err(FusionAuthClientError::transport)?;

            tracing::warn!(body=%body, "user not registered to application");
            Err(FusionAuthClientError::UserNotRegistered)
        }
        // 404: no such login, or the wrong password. 423: FusionAuth has locked
        // the account. Neither says which, so neither does the answer.
        reqwest::StatusCode::NOT_FOUND | reqwest::StatusCode::LOCKED => {
            Err(FusionAuthClientError::IncorrectCode)
        }
        // 203: the password must be changed. 213: the account is locked by
        // login rules. 242: a second factor is required. FusionAuth answers
        // these only for an account whose password was right, so a distinct
        // answer would tell a guesser which accounts exist. Same refusal; the
        // person signs in with the emailed code (or resets the password).
        _ if matches!(status.as_u16(), 203 | 213 | 242) => {
            tracing::warn!(status=%status, "password sign-in needs more than a password");
            Err(FusionAuthClientError::IncorrectCode)
        }
        _ => {
            let headers = res.headers().clone();
            let body = res.text().await.map_err(FusionAuthClientError::transport)?;

            if status.as_u16() == 212 {
                // Email not verified
                tracing::warn!(status=%status, body=%body, "user not verified");
                return Err(FusionAuthClientError::UserNotVerified);
            }

            Err(FusionAuthClientError::unexpected(status, &headers, body))
        }
    }
}

impl FusionAuthClient {
    /// Performs a password-based login with the given email and password.
    #[tracing::instrument(skip(self, password), fields(application_id=%self.client_id, fusion_auth_base_url=%self.fusion_auth_base_url))]
    pub async fn password_login(&self, email: &str, password: &str) -> Result<(String, String)> {
        let session = self.password_login_session(email, password).await?;
        Ok((session.token, session.refresh_token))
    }

    /// [`Self::password_login`], with who signed in.
    #[tracing::instrument(skip(self, password), fields(application_id=%self.client_id, fusion_auth_base_url=%self.fusion_auth_base_url))]
    pub async fn password_login_session(
        &self,
        email: &str,
        password: &str,
    ) -> Result<PasswordSession> {
        login(
            &self.auth_client,
            &self.fusion_auth_base_url,
            PasswordLoginRequest {
                application_id: Cow::Borrowed(&self.client_id),
                login_id: Cow::Borrowed(email),
                password: Cow::Borrowed(password),
            },
        )
        .await
    }
}

/// `user.data` key that records the person chose their own password.
pub const PASSWORD_SET_KEY: &str = "passwordSet";

/// Why FusionAuth would not take a new password.
#[derive(Debug)]
pub enum SetPasswordError {
    /// FusionAuth's password policy refused the new password. Each entry is
    /// FusionAuth's own wording, safe to show to the person.
    Rejected(Vec<String>),
    /// The current password given was wrong, or the login does not exist.
    /// FusionAuth answers both with the same 404.
    WrongCurrentPassword,
    /// FusionAuth failed in some other way.
    Other(FusionAuthClientError),
}

impl From<FusionAuthClientError> for SetPasswordError {
    fn from(error: FusionAuthClientError) -> Self {
        Self::Other(error)
    }
}

/// The field errors of a FusionAuth 400, as plain sentences.
fn field_error_messages(body: &str) -> Vec<String> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    let mut messages = Vec::new();
    for key in ["fieldErrors", "generalErrors"] {
        match value.get(key) {
            Some(serde_json::Value::Object(fields)) => {
                for errors in fields.values() {
                    collect_messages(errors, &mut messages);
                }
            }
            Some(errors) => collect_messages(errors, &mut messages),
            None => {}
        }
    }
    messages.dedup();
    messages
}

fn collect_messages(errors: &serde_json::Value, out: &mut Vec<String>) {
    if let Some(list) = errors.as_array() {
        out.extend(
            list.iter()
                .filter_map(|error| error.get("message")?.as_str())
                .map(str::to_string),
        );
    }
}

async fn read_set_password_response(
    res: reqwest::Response,
) -> std::result::Result<(), SetPasswordError> {
    let status = res.status();
    if status.is_success() {
        return Ok(());
    }
    let headers = res.headers().clone();
    let body = res.text().await.map_err(FusionAuthClientError::transport)?;
    match status {
        reqwest::StatusCode::BAD_REQUEST => {
            let messages = field_error_messages(&body);
            if messages.is_empty() {
                Err(FusionAuthClientError::unexpected(status, &headers, body).into())
            } else {
                Err(SetPasswordError::Rejected(messages))
            }
        }
        reqwest::StatusCode::NOT_FOUND => Err(SetPasswordError::WrongCurrentPassword),
        _ => Err(FusionAuthClientError::unexpected(status, &headers, body).into()),
    }
}

impl FusionAuthClient {
    /// Sets a user's password and records that the person chose it
    /// (`data.passwordSet`). FusionAuth hashes it and applies its password
    /// policy; the caller has already proven who is asking.
    /// https://fusionauth.io/docs/apis/users#update-a-user-partial
    #[tracing::instrument(skip(self, password), fields(application_id=%self.client_id))]
    pub async fn set_user_password(
        &self,
        user_id: &str,
        password: &str,
    ) -> std::result::Result<(), SetPasswordError> {
        let res = self
            .auth_client
            .client()
            .patch(format!("{}/api/user/{user_id}", self.fusion_auth_base_url))
            .json(&serde_json::json!({
                "user": { "password": password, "data": { PASSWORD_SET_KEY: true } }
            }))
            .send()
            .await
            .map_err(FusionAuthClientError::transport)?;
        read_set_password_response(res).await
    }

    /// Records that the person chose their own password (`data.passwordSet`).
    #[tracing::instrument(skip(self), fields(application_id=%self.client_id))]
    pub async fn mark_password_chosen(&self, user_id: &str) -> Result<()> {
        let res = self
            .auth_client
            .client()
            .patch(format!("{}/api/user/{user_id}", self.fusion_auth_base_url))
            .json(&serde_json::json!({ "user": { "data": { PASSWORD_SET_KEY: true } } }))
            .send()
            .await
            .map_err(FusionAuthClientError::transport)?;
        if res.status().is_success() {
            Ok(())
        } else {
            Err(FusionAuthClientError::unexpected_response(res).await)
        }
    }

    /// Changes a password for someone who gives the current one. FusionAuth
    /// checks the current password and the policy for the new one.
    /// https://fusionauth.io/docs/apis/users#change-a-users-password
    #[tracing::instrument(skip(self, current_password, password), fields(application_id=%self.client_id))]
    pub async fn change_user_password(
        &self,
        email: &str,
        current_password: &str,
        password: &str,
    ) -> std::result::Result<(), SetPasswordError> {
        let res = self
            .auth_client
            .client()
            .post(format!(
                "{}/api/user/change-password",
                self.fusion_auth_base_url
            ))
            .json(&serde_json::json!({
                "loginId": email,
                "applicationId": self.client_id,
                "currentPassword": current_password,
                "password": password,
            }))
            .send()
            .await
            .map_err(FusionAuthClientError::transport)?;
        read_set_password_response(res).await
    }

    /// Whether the person has chosen a password (as opposed to the random one
    /// every account is created with).
    /// https://fusionauth.io/docs/apis/users#retrieve-a-user
    #[tracing::instrument(skip(self), fields(application_id=%self.client_id))]
    pub async fn user_has_chosen_password(&self, user_id: &str) -> Result<bool> {
        let res = self
            .auth_client
            .client()
            .get(format!("{}/api/user/{user_id}", self.fusion_auth_base_url))
            .send()
            .await
            .map_err(FusionAuthClientError::transport)?;
        match res.status() {
            reqwest::StatusCode::OK => {
                let body = res
                    .json::<serde_json::Value>()
                    .await
                    .map_err(FusionAuthClientError::transport)?;
                Ok(password_was_chosen(&body))
            }
            reqwest::StatusCode::NOT_FOUND => Err(FusionAuthClientError::UserDoesNotExist),
            _ => Err(FusionAuthClientError::unexpected_response(res).await),
        }
    }
}

/// How long after an account is created its password may change and still be
/// the one given at creation (a random one, set while the account is made).
const CREATION_SLACK_MS: i64 = 10_000;

/// Whether the person has a password of their own: they chose one in the
/// app (`passwordSet`), or the password was changed some time after the
/// account was made, which covers accounts that had one before the flag
/// existed and passwords FusionAuth itself reset.
fn password_was_chosen(user_body: &serde_json::Value) -> bool {
    if user_body
        .pointer(&format!("/user/data/{PASSWORD_SET_KEY}"))
        .and_then(serde_json::Value::as_bool)
        == Some(true)
    {
        return true;
    }
    let instant = |field: &str| {
        user_body
            .pointer(&format!("/user/{field}"))
            .and_then(serde_json::Value::as_i64)
    };
    match (
        instant("passwordLastUpdateInstant"),
        instant("insertInstant"),
    ) {
        (Some(updated), Some(created)) => updated - created > CREATION_SLACK_MS,
        _ => false,
    }
}

impl FusionAuthClient {
    /// Ends every session of the user: all their refresh tokens. A user
    /// FusionAuth has no tokens for counts as done.
    /// https://fusionauth.io/docs/apis/jwt/revoke-refresh-tokens
    pub async fn revoke_user_refresh_tokens(&self, user_id: &str) -> Result<()> {
        let res = self
            .auth_client
            .client()
            .delete(format!("{}/api/jwt/refresh", self.fusion_auth_base_url))
            .query(&[("userId", user_id)])
            .send()
            .await
            .map_err(FusionAuthClientError::transport)?;
        match res.status() {
            reqwest::StatusCode::OK | reqwest::StatusCode::NOT_FOUND => Ok(()),
            _ => Err(FusionAuthClientError::unexpected_response(res).await),
        }
    }
}

#[cfg(test)]
mod test;
