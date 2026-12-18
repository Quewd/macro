use anyhow::Context;

use crate::MacroCache;

/// Failed password sign-ins for an address. Wrong guesses are counted here;
/// a good sign-in clears it.
macro_rules! password_failures_key {
    ($email:expr) => {
        format!("rtl_password_failures:{}", $email)
    };
}

/// Password sign-in attempts from one address on the network.
macro_rules! password_ip_key {
    ($ip:expr) => {
        format!("rtl_password_ip:{}", $ip)
    };
}

/// Set when someone has just proven who they are (a password, or a code from
/// their inbox). Setting a password without the current one needs it.
macro_rules! fresh_sign_in_key {
    ($user_id:expr) => {
        format!("fresh_sign_in:{}", $user_id)
    };
}

impl MacroCache {
    /// Wrong passwords counted against this address in the current window.
    pub async fn get_password_failures(&self, email: &str) -> anyhow::Result<u64> {
        let normalized =
            email_validator::normalize_email(email).context("unable to normalize email")?;
        Ok(
            quewd_redis::get::get_optional::<u64>(&self.inner, &password_failures_key!(normalized))
                .await?
                .unwrap_or(0),
        )
    }

    /// Counts one wrong password. The window restarts with each failure, so
    /// a locked address stays locked while someone keeps guessing.
    pub async fn increment_password_failures(
        &self,
        email: &str,
        window_seconds: i64,
    ) -> anyhow::Result<()> {
        let normalized =
            email_validator::normalize_email(email).context("unable to normalize email")?;
        quewd_redis::incr::incr_with_expiry(
            &self.inner,
            &password_failures_key!(normalized),
            window_seconds,
        )
        .await
    }

    /// Forgets the failures for an address after a good sign-in.
    pub async fn clear_password_failures(&self, email: &str) -> anyhow::Result<()> {
        let normalized =
            email_validator::normalize_email(email).context("unable to normalize email")?;
        quewd_redis::delete::delete(&self.inner, &password_failures_key!(normalized)).await
    }

    /// Password sign-in attempts counted for a network address.
    pub async fn get_password_ip_attempts(&self, ip: &str) -> anyhow::Result<u64> {
        Ok(
            quewd_redis::get::get_optional::<u64>(&self.inner, &password_ip_key!(ip))
                .await?
                .unwrap_or(0),
        )
    }

    /// Counts one password sign-in attempt from a network address.
    pub async fn increment_password_ip_attempts(
        &self,
        ip: &str,
        window_seconds: i64,
    ) -> anyhow::Result<()> {
        quewd_redis::incr::incr_with_expiry(&self.inner, &password_ip_key!(ip), window_seconds)
            .await
    }

    /// Records that this user has just signed in.
    pub async fn mark_fresh_sign_in(
        &self,
        user_id: &str,
        expiry_seconds: u64,
    ) -> anyhow::Result<()> {
        quewd_redis::set::set_with_expiry(
            &self.inner,
            &fresh_sign_in_key!(user_id),
            "1",
            expiry_seconds,
        )
        .await
    }

    /// Whether this user has signed in recently enough to set a password
    /// without giving the current one.
    pub async fn has_fresh_sign_in(&self, user_id: &str) -> anyhow::Result<bool> {
        Ok(
            quewd_redis::get::get_optional::<String>(&self.inner, &fresh_sign_in_key!(user_id))
                .await?
                .is_some(),
        )
    }
}
