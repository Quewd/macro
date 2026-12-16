use crate::testing::TestRelay;
use crate::{SesClient, SmtpEmail, Transport};

const SENDER: &str = "hello@example.com";

fn client(relay: &TestRelay, sender: &str) -> SesClient {
    SesClient {
        transport: Transport::Smtp(relay.client()),
        sender: Some(sender.to_owned()),
    }
}

#[tokio::test]
async fn every_email_leaves_from_the_configured_sender() {
    let mut relay = TestRelay::start(SENDER).await;
    client(&relay, SENDER)
        .send_email("new@example.com", "Hi", "<p>Hi</p>")
        .await
        .expect("accepted");
    let message = relay.accepted().expect("a message");
    assert!(message.contains(&format!("From: {SENDER}")));
    assert!(message.contains("To: new@example.com"));
}

#[tokio::test]
async fn a_refused_sender_is_an_error() {
    let mut relay = TestRelay::start(SENDER).await;
    let sent = client(&relay, "other@example.com")
        .send_email("new@example.com", "Hi", "<p>Hi</p>")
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
    let sent = client(&relay, "hello@example.com\r\nBcc: x@example.com")
        .send_email("new@example.com", "Hi", "<p>Hi</p>")
        .await;
    assert!(sent.is_err());
    assert!(relay.accepted().is_none());
}

#[tokio::test]
async fn nothing_is_sent_without_a_sender() {
    let mut relay = TestRelay::start(SENDER).await;
    let client = SesClient {
        sender: None,
        ..client(&relay, SENDER)
    };
    let error = client
        .send_email("new@example.com", "Hi", "<p>Hi</p>")
        .await
        .expect_err("no sender");
    assert!(error.to_string().contains("MAIL_FROM_ADDRESS"));
    assert!(relay.accepted().is_none());
}
