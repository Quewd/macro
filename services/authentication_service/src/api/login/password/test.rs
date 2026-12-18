//! The handler's refusals are built in `service::password_login`; these check
//! the route keeps using them.
use crate::service::password_login::refusal;
use axum::http::StatusCode;
use fusionauth::error::FusionAuthClientError;

#[test]
fn a_wrong_email_or_password_is_a_401() {
    for error in [
        FusionAuthClientError::IncorrectCode,
        FusionAuthClientError::UserDoesNotExist,
    ] {
        assert_eq!(refusal(&error).0, StatusCode::UNAUTHORIZED, "{error}");
    }
}

#[test]
fn a_real_failure_stays_a_500() {
    assert_eq!(
        refusal(&FusionAuthClientError::InvalidGrant).0,
        StatusCode::INTERNAL_SERVER_ERROR
    );
}
