//! The one reviewer sign-in for the Apple and Google app review.
//!
//! Store reviewers cannot read the inbox a sign-in code is mailed to, so one
//! account may sign in with a fixed code instead. Narrow on purpose:
//!
//! - Exactly one email address, from `REVIEWER_LOGIN_EMAIL`.
//! - The server holds only the SHA-256 (hex) of the code,
//!   `REVIEWER_LOGIN_CODE_HASH`; the code itself is never stored here.
//! - Off when either variable is unset, blank or malformed, and off while
//!   `REVIEWER_LOGIN_DISABLED` is `true` (the hard switch).
//! - Every other address is untouched: its code is the emailed one.
//!
//! The code replaces the emailed code at the callback only. The sign-in is
//! still started, and the session still comes from FusionAuth, so the account
//! is a normal one with no extra rights. The callback's per-email rate limit
//! (`login_code`) applies to guesses.

use sha2::{Digest, Sha256};

#[derive(Clone, Default)]
pub(crate) struct ReviewerLogin {
    enabled: Option<Enabled>,
}

#[derive(Clone)]
struct Enabled {
    email: String,
    code_hash: [u8; 32],
}

impl ReviewerLogin {
    /// Off.
    pub(crate) fn off() -> Self {
        Self::default()
    }

    /// From the three variables' values. Anything unusable turns it off.
    pub(crate) fn from_values(
        email: Option<&str>,
        code_hash_hex: Option<&str>,
        disabled: Option<&str>,
    ) -> Self {
        if disabled.is_some_and(|value| value.trim().eq_ignore_ascii_case("true")) {
            return Self::off();
        }
        let email = email.map(|e| e.trim().to_lowercase()).unwrap_or_default();
        if email.is_empty() || !email_validator::is_valid_email(&email) {
            return Self::off();
        }
        let Some(code_hash) = code_hash_hex.and_then(|h| decode_hash(h.trim())) else {
            return Self::off();
        };
        Self {
            enabled: Some(Enabled { email, code_hash }),
        }
    }

    pub(crate) fn is_enabled(&self) -> bool {
        self.enabled.is_some()
    }

    /// Whether `email` is the reviewer address (and the feature is on).
    pub(crate) fn is_reviewer(&self, email: &str) -> bool {
        self.enabled
            .as_ref()
            .is_some_and(|e| e.email == email.trim().to_lowercase())
    }

    /// Whether `code` is the fixed code for `email`. False for every other
    /// address, for a wrong code, and while off.
    pub(crate) fn accepts(&self, email: &str, code: &str) -> bool {
        let Some(enabled) = &self.enabled else {
            return false;
        };
        let given: [u8; 32] = Sha256::digest(code.as_bytes()).into();
        // Compare every byte whatever the first mismatch, and the address too.
        let same_code = given
            .iter()
            .zip(enabled.code_hash.iter())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0;
        let same_email = enabled.email == email.trim().to_lowercase();
        same_code & same_email
    }
}

fn decode_hash(hex: &str) -> Option<[u8; 32]> {
    if hex.len() != 64 || !hex.is_ascii() {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

#[cfg(test)]
mod test;
