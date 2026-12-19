use super::*;

fn retry_after(refusal: Refusal) -> (StatusCode, Option<String>) {
    let response = refused(refusal);
    let after = response
        .headers()
        .get(header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    (response.status(), after)
}

// Site audit 12-18: Chat on a phone answered 409 while the same account
// synced elsewhere, and the client, told no time, waited its 30 s default.
#[test]
fn a_stream_already_open_for_the_account_is_asked_again_in_seconds() {
    assert_eq!(
        retry_after(Refusal::AlreadyOpen),
        (StatusCode::CONFLICT, Some("5".to_owned()))
    );
    assert_eq!(
        retry_after(Refusal::Full),
        (StatusCode::TOO_MANY_REQUESTS, Some("30".to_owned()))
    );
}
