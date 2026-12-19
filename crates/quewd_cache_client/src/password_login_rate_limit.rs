use anyhow::Context;

use crate::QuewdCache;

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

impl QuewdCache {
    /// Slots held against this address in the window (a read, for checks).
    pub async fn get_password_failures(&self, email: &str) -> anyhow::Result<u64> {
        let normalized =
            email_validator::normalize_email(email).context("unable to normalize email")?;
        Ok(
            quewd_redis::get::get_optional::<u64>(&self.inner, &password_failures_key!(normalized))
                .await?
                .unwrap_or(0),
        )
    }

    /// Takes a slot against this address before the password is checked and
    /// returns how many are now held in the window. Counting first and
    /// deciding from the answer is what keeps parallel guesses from all
    /// seeing an empty count. A wrong password keeps its slot, a good
    /// sign-in clears them all, and a refusal that was not a guess gives its
    /// slot back. The window restarts with each slot, so a locked address
    /// stays locked while someone keeps guessing.
    pub async fn reserve_password_attempt(
        &self,
        email: &str,
        window_seconds: i64,
    ) -> anyhow::Result<u64> {
        let normalized =
            email_validator::normalize_email(email).context("unable to normalize email")?;
        let count = quewd_redis::incr::incr_with_expiry_returning(
            &self.inner,
            &password_failures_key!(normalized),
            window_seconds,
        )
        .await?;
        Ok(u64::try_from(count).unwrap_or(0))
    }

    /// Gives back a slot taken by `reserve_password_attempt` when the
    /// refusal was not a wrong guess (FusionAuth down, say).
    pub async fn release_password_attempt(&self, email: &str) -> anyhow::Result<()> {
        let normalized =
            email_validator::normalize_email(email).context("unable to normalize email")?;
        quewd_redis::incr::decr_floor_zero(&self.inner, &password_failures_key!(normalized)).await
    }

    /// Forgets the failures for an address after a good sign-in.
    pub async fn clear_password_failures(&self, email: &str) -> anyhow::Result<()> {
        let normalized =
            email_validator::normalize_email(email).context("unable to normalize email")?;
        quewd_redis::delete::delete(&self.inner, &password_failures_key!(normalized)).await
    }

    /// Counts one password sign-in attempt from a network address and
    /// returns how many that is in the window, counting this one.
    pub async fn take_password_ip_attempt(
        &self,
        ip: &str,
        window_seconds: i64,
    ) -> anyhow::Result<u64> {
        let count = quewd_redis::incr::incr_with_expiry_returning(
            &self.inner,
            &password_ip_key!(ip),
            window_seconds,
        )
        .await?;
        Ok(u64::try_from(count).unwrap_or(0))
    }

    /// Records that this user has just signed in, as the hash of a proof only
    /// the device that signed in was given.
    pub async fn mark_fresh_sign_in(
        &self,
        user_id: &str,
        proof_hash: &str,
        expiry_seconds: u64,
    ) -> anyhow::Result<()> {
        quewd_redis::set::set_with_expiry(
            &self.inner,
            &fresh_sign_in_key!(user_id),
            proof_hash,
            expiry_seconds,
        )
        .await
    }

    /// Whether `proof_hash` is the one stored by the latest sign-in of this
    /// user, still in its window.
    pub async fn has_fresh_sign_in(&self, user_id: &str, proof_hash: &str) -> anyhow::Result<bool> {
        Ok(
            quewd_redis::get::get_optional::<String>(&self.inner, &fresh_sign_in_key!(user_id))
                .await?
                .is_some_and(|stored| stored == proof_hash),
        )
    }
}
