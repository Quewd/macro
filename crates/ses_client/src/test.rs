use crate::testing::TestRelay;
use crate::{SesClient, SmtpEmail, Transport};

const SENDER: &str = "hello@example.com";

fn client(relay: &TestRelay, sender: Option<&str>) -> SesClient {
    SesClient {
        transport: Transport::Smtp(relay.client()),
        sender: sender.map(str::to_owned),
        invite_email: None,
        environment: "local".to_owned(),
    }
}

#[tokio::test]
async fn the_configured_sender_replaces_the_callers() {
    let mut relay = TestRelay::start(SENDER).await;
    client(&relay, Some(SENDER))
        .send_email("auth@example.org", "new@example.com", "Hi", "<p>Hi</p>")
        .await
        .expect("accepted");
    let message = relay.accepted().expect("a message");
    assert!(message.contains(&format!("From: {SENDER}")));
    assert!(message.contains("To: new@example.com"));
}

#[tokio::test]
async fn a_refused_sender_is_an_error() {
    let mut relay = TestRelay::start(SENDER).await;
    let sent = client(&relay, None)
        .send_email("auth@example.org", "new@example.com", "Hi", "<p>Hi</p>")
        .await;
    assert!(sent.is_err());
    assert!(relay.accepted().is_none());
}

#[tokio::test]
async fn a_full_email_keeps_its_names_replies_and_both_bodies() {
    let mut relay = TestRelay::start(SENDER).await;
    for (from, header) in [
        (
            format!("\"Alice (via Quewd)\" <{SENDER}>"),
            format!("From: \"Alice (via Quewd)\" <{SENDER}>"),
        ),
        (
            format!("=?UTF-8?Q?Jos=C3=A9_=28via_Quewd=29?= <{SENDER}>"),
            format!("From: =?UTF-8?Q?Jos=C3=A9_=28via_Quewd=29?= <{SENDER}>"),
        ),
    ] {
        relay
            .client()
            .send(&SmtpEmail {
                from: &from,
                to: "new@example.com",
                reply_to: Some("alice@example.com"),
                subject: "Hi",
                html: "<p>html body</p>",
                text: Some("text body"),
            })
            .await
            .expect("accepted");
        let message = relay.accepted().expect("a message");
        assert!(message.contains(&header), "{message}");
        assert!(message.contains("Reply-To: alice@example.com"));
        assert!(message.contains("html body") && message.contains("text body"));
    }
}

#[tokio::test]
async fn a_line_break_in_the_sender_is_refused() {
    let mut relay = TestRelay::start(SENDER).await;
    let sent = client(&relay, Some("hello@example.com\r\nBcc: x@example.com"))
        .send_email("auth@example.org", "new@example.com", "Hi", "<p>Hi</p>")
        .await;
    assert!(sent.is_err());
    assert!(relay.accepted().is_none());
}
