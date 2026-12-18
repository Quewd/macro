//! Rules for password sign-in: what a refusal says, when an address locks, and
//! how a new password proves it is the person. Pure: no FusionAuth, no Redis.
use authentication_service::service::password_login::*;
use axum::{Json, http::StatusCode, response::IntoResponse};
use fusionauth::error::FusionAuthClientError;
use model::response::ErrorResponse;
use std::time::Duration;
use tokio::time::Instant;

fn body_of(response: (StatusCode, Json<ErrorResponse<'static>>)) -> (StatusCode, String) {
    let status = response.0;
    let message = response.1.0.message.to_string();
    (status, message)
}

#[test]
fn an_unknown_address_and_a_wrong_password_answer_the_same() {
    let wrong = body_of(refusal(&FusionAuthClientError::IncorrectCode));
    let unknown = body_of(refusal(&FusionAuthClientError::UserDoesNotExist));
    assert_eq!(wrong, unknown);
    assert_eq!(wrong.0, StatusCode::UNAUTHORIZED);
    assert_eq!(wrong.1, REFUSED_MESSAGE);
}

#[test]
fn the_refusal_never_names_the_address() {
    let (_, message) = body_of(refusal(&FusionAuthClientError::UserDoesNotExist));
    assert!(!message.contains('@'));
    assert!(!message.to_lowercase().contains("exist"));
    assert!(!message.to_lowercase().contains("not found"));
}

#[test]
fn fusionauth_being_down_is_a_server_error_not_a_wrong_password() {
    assert_eq!(
        refusal(&FusionAuthClientError::InvalidGrant).0,
        StatusCode::INTERNAL_SERVER_ERROR
    );
    assert!(!counts_as_failure(&FusionAuthClientError::InvalidGrant));
}

#[test]
fn only_a_wrong_or_unknown_login_counts_against_the_address() {
    assert!(counts_as_failure(&FusionAuthClientError::IncorrectCode));
    assert!(counts_as_failure(&FusionAuthClientError::UserDoesNotExist));
    assert!(!counts_as_failure(&FusionAuthClientError::UserNotVerified));
}

#[test]
fn ten_failures_lock_the_address_and_nine_do_not() {
    assert!(!locked_out(MAX_FAILURES - 1));
    assert!(locked_out(MAX_FAILURES));
    assert!(locked_out(MAX_FAILURES + 50));
}

#[test]
fn a_busy_network_address_is_limited() {
    assert!(!ip_limited(MAX_ATTEMPTS_PER_IP_PER_MINUTE - 1));
    assert!(ip_limited(MAX_ATTEMPTS_PER_IP_PER_MINUTE));
}

#[test]
fn a_lock_answers_429() {
    let response = too_many_tries().into_response();
    assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
}

#[test]
fn passwords_that_are_empty_or_enormous_never_reach_fusionauth() {
    assert!(!password_fits(""));
    assert!(password_fits("correct horse battery staple"));
    assert!(password_fits(&"a".repeat(MAX_PASSWORD_CHARS)));
    assert!(!password_fits(&"a".repeat(MAX_PASSWORD_CHARS + 1)));
}

#[tokio::test]
async fn a_quick_refusal_waits_out_the_floor() {
    let floor = Duration::from_millis(80);
    let started = Instant::now();
    hold_to_floor(started, floor).await;
    assert!(started.elapsed() >= floor);
}

#[tokio::test]
async fn a_slow_refusal_is_not_held_longer() {
    let floor = Duration::from_millis(20);
    let started = Instant::now() - Duration::from_millis(500);
    let before = Instant::now();
    hold_to_floor(started, floor).await;
    assert!(before.elapsed() < Duration::from_millis(15));
}

#[test]
fn the_floor_covers_a_password_hash() {
    assert!(REFUSAL_FLOOR >= Duration::from_millis(500));
}

#[test]
fn a_current_password_is_always_checked_a_fresh_sign_in_alone_is_enough_and_nothing_is_refused() {
    assert_eq!(
        set_password_proof(true, Some("old")),
        SetPasswordProof::CurrentPassword("old")
    );
    assert_eq!(
        set_password_proof(false, Some("old")),
        SetPasswordProof::CurrentPassword("old")
    );
    assert_eq!(
        set_password_proof(true, None),
        SetPasswordProof::FreshSignIn
    );
    assert_eq!(
        set_password_proof(true, Some("")),
        SetPasswordProof::FreshSignIn
    );
    assert_eq!(set_password_proof(false, None), SetPasswordProof::Missing);
    assert_eq!(
        set_password_proof(false, Some("")),
        SetPasswordProof::Missing
    );
}

#[test]
fn the_policy_message_is_fusionauths_own_words() {
    assert_eq!(
        policy_message(&["Too short.".into(), "Needs a number.".into()]),
        "Too short. Needs a number."
    );
    assert!(policy_message(&[]).contains("not allowed"));
}
