//! Rules for signing in and setting a password: how many wrong guesses, how
//! long a refusal takes, and what a refusal says.
//!
//! Passwords themselves live in FusionAuth, which hashes them and applies its
//! password policy. Nothing here sees a stored password; it only decides when
//! to stop trying and keeps every refusal looking the same.

use std::time::Duration;

use axum::{Json, http::StatusCode};
use fusionauth::error::FusionAuthClientError;
use model::response::ErrorResponse;
use tokio::time::Instant;

/// Wrong passwords an address may collect before it is locked.
pub const MAX_FAILURES: u64 = 10;
/// How long a lock lasts, and the window failures are counted in. Each new
/// failure restarts it.
pub const LOCKOUT_SECONDS: i64 = 15 * 60;
/// Sign-in attempts one network address may make a minute.
pub const MAX_ATTEMPTS_PER_IP_PER_MINUTE: u64 = 30;
/// The window the per-address count is kept for.
pub const IP_WINDOW_SECONDS: i64 = 60;
/// How long a refusal takes at the least. FusionAuth answers an unknown login
/// faster than a wrong password (it has no hash to check), so every refusal
/// waits until this long has passed and the two cannot be told apart by time.
pub const REFUSAL_FLOOR: Duration = Duration::from_millis(900);
/// How long after signing in a person may set a password without giving the
/// current one.
pub const FRESH_SIGN_IN_SECONDS: u64 = 5 * 60;
/// The longest password accepted. FusionAuth hashes what it is given, so an
/// enormous one is a cheap way to burn its time.
pub const MAX_PASSWORD_CHARS: usize = 256;

/// Said when sign-in cannot safely be checked right now.
pub const UNAVAILABLE_MESSAGE: &str =
    "sign-in by password is unavailable right now. Email yourself a code to sign in.";

/// What every refused sign-in says, whether the address has an account or not.
pub const REFUSED_MESSAGE: &str = "incorrect email or password";
/// What a locked address or a busy network says.
pub const LOCKED_MESSAGE: &str = "too many tries, wait 15 minutes or sign in with an emailed code";

/// Whether this many failures lock the address.
pub fn locked_out(failures: u64) -> bool {
    failures >= MAX_FAILURES
}

/// Whether this many attempts from one network address are too many.
pub fn ip_limited(attempts: u64) -> bool {
    attempts >= MAX_ATTEMPTS_PER_IP_PER_MINUTE
}

/// The answer to a sign-in FusionAuth refused. A wrong password and an
/// unknown address are the same answer, byte for byte.
pub fn refusal(error: &FusionAuthClientError) -> (StatusCode, Json<ErrorResponse<'static>>) {
    let (status, message) = match error {
        // Only reached after the password was right.
        FusionAuthClientError::UserNotVerified => (
            StatusCode::UNAUTHORIZED,
            "user has not verified their primary email",
        ),
        FusionAuthClientError::IncorrectCode | FusionAuthClientError::UserDoesNotExist => {
            (StatusCode::UNAUTHORIZED, REFUSED_MESSAGE)
        }
        _ => (StatusCode::INTERNAL_SERVER_ERROR, "unable to login user"),
    };
    (
        status,
        Json(ErrorResponse {
            message: message.into(),
        }),
    )
}

/// The answer to an address or network that has tried too often.
pub fn too_many_tries() -> (StatusCode, Json<ErrorResponse<'static>>) {
    (
        StatusCode::TOO_MANY_REQUESTS,
        Json(ErrorResponse {
            message: LOCKED_MESSAGE.into(),
        }),
    )
}

/// The answer when the tries cannot be counted: no, rather than a free guess.
pub fn unavailable() -> (StatusCode, Json<ErrorResponse<'static>>) {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(ErrorResponse {
            message: UNAVAILABLE_MESSAGE.into(),
        }),
    )
}

/// Whether a failure counts against the address: only a wrong or unknown
/// login does, never FusionAuth being down.
pub fn counts_as_failure(error: &FusionAuthClientError) -> bool {
    matches!(
        error,
        FusionAuthClientError::IncorrectCode | FusionAuthClientError::UserDoesNotExist
    )
}

/// Waits until `floor` has passed since `started`.
pub async fn hold_to_floor(started: Instant, floor: Duration) {
    tokio::time::sleep_until(started + floor).await;
}

/// A password FusionAuth may be asked about: not empty, not enormous. Its
/// policy decides everything else.
pub fn password_fits(password: &str) -> bool {
    !password.is_empty() && password.chars().count() <= MAX_PASSWORD_CHARS
}

/// How a request to set a password proves it is the person.
#[derive(Debug, PartialEq, Eq)]
pub enum SetPasswordProof<'a> {
    /// They gave the current password; FusionAuth checks it.
    CurrentPassword(&'a str),
    /// They signed in a moment ago.
    FreshSignIn,
    /// Neither: ask them to sign in again.
    Missing,
}

/// A current password, when given, is always checked, even right after a
/// sign-in. Otherwise a recent sign-in is enough.
pub fn set_password_proof(
    fresh_sign_in: bool,
    current_password: Option<&str>,
) -> SetPasswordProof<'_> {
    match current_password.filter(|password| !password.is_empty()) {
        Some(current) => SetPasswordProof::CurrentPassword(current),
        None if fresh_sign_in => SetPasswordProof::FreshSignIn,
        None => SetPasswordProof::Missing,
    }
}

/// What to tell a person whose new password FusionAuth refused: its own
/// words, or a plain line when it gave none.
pub fn policy_message(messages: &[String]) -> String {
    match messages {
        [] => "That password is not allowed. Try a longer one.".to_string(),
        messages => messages.join(" "),
    }
}

/// A proof only the signing-in device holds: 256 random bits, and the hash the
/// server keeps (never the proof itself).
pub fn new_fresh_proof() -> (String, String) {
    let proof = format!(
        "{}{}",
        quewd_uuid::Uuid::new_v4().simple(),
        quewd_uuid::Uuid::new_v4().simple()
    );
    let hash = fresh_proof_hash(&proof);
    (proof, hash)
}

/// What the server keeps in place of a proof.
pub fn fresh_proof_hash(proof: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(proof.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
