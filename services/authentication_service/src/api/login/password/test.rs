use super::login_failure;
use axum::http::StatusCode;
use fusionauth::error::FusionAuthClientError;

#[test]
fn a_wrong_email_or_password_is_a_401() {
    for error in [
        FusionAuthClientError::IncorrectCode,
        FusionAuthClientError::UserDoesNotExist,
    ] {
        assert_eq!(login_failure(&error).0, StatusCode::UNAUTHORIZED, "{error}");
    }
}

#[test]
fn a_real_failure_stays_a_500() {
    assert_eq!(
        login_failure(&FusionAuthClientError::InvalidGrant).0,
        StatusCode::INTERNAL_SERVER_ERROR
    );
}
