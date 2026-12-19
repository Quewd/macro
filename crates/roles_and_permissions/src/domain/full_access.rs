//! Accounts the operator names as holding every model, with no plan behind them.
//!
//! `QUEWD_FULL_ACCESS_EMAILS` is a JSON list of email addresses. A listed
//! account is treated as paid for model access only: nothing is written to the
//! database and no other professional feature changes.

quewd_env_var::maybe_env_var! {
    /// JSON list of emails that get every model (`QUEWD_FULL_ACCESS_EMAILS`).
    struct QuewdFullAccessEmails;
}

/// Whether `email` is in the JSON list `raw`. A missing, empty or malformed
/// list names nobody, so a bad value can never widen access.
#[must_use]
pub fn is_listed(raw: Option<&str>, email: &str) -> bool {
    let Some(raw) = raw else { return false };
    let Ok(list) = serde_json::from_str::<Vec<String>>(raw) else {
        // Never log the value: it is a list of email addresses.
        tracing::warn!("QUEWD_FULL_ACCESS_EMAILS is not a JSON list of strings; nobody is listed");
        return false;
    };
    let email = email.trim();
    !email.is_empty()
        && list
            .iter()
            .any(|item| item.trim().eq_ignore_ascii_case(email))
}

/// The raw `QUEWD_FULL_ACCESS_EMAILS` value, if the operator set one.
#[must_use]
pub fn configured_list() -> Option<String> {
    QuewdFullAccessEmails::new().map(|value| (*value).to_owned())
}

/// Whether the operator listed `email` in `QUEWD_FULL_ACCESS_EMAILS`.
#[must_use]
pub fn has_full_access(email: &str) -> bool {
    is_listed(configured_list().as_deref(), email)
}

#[cfg(test)]
mod test;
