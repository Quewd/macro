use super::*;
use ses_client::testing::TestRelay;

const SENDER: &str = "hello@example.com";

/// An SES that nothing answers for, as on a deployment without one.
fn no_ses() -> aws_sdk_sesv2::Client {
    let config = aws_sdk_sesv2::Config::builder()
        .behavior_version(aws_sdk_sesv2::config::BehaviorVersion::latest())
        .region(aws_sdk_sesv2::config::Region::new("us-east-1"))
        .credentials_provider(aws_sdk_sesv2::config::Credentials::new(
            "test", "test", None, None, "test",
        ))
        .retry_config(aws_sdk_sesv2::config::retry::RetryConfig::disabled())
        .endpoint_url("http://127.0.0.1:1")
        .build();
    aws_sdk_sesv2::Client::from_conf(config)
}

fn invite(from: &str) -> OutgoingEmail<'static> {
    OutgoingEmail {
        from: from.to_owned(),
        to: "new@example.com",
        reply_to: Some("alice@example.com"),
        subject: "Join Acme",
        html_body: "<p>html body</p>",
        text_body: Some("text body"),
        tracking: None,
    }
}

#[tokio::test]
async fn an_invite_leaves_through_the_configured_relay() {
    let mut relay = TestRelay::start(SENDER).await;
    let transport = EmailTransport::new(Some(relay.client()), no_ses());

    transport
        .send_email(&invite(&format!("\"Alice (via Quewd)\" <{SENDER}>")))
        .await
        .expect("sent");

    let message = relay.accepted().expect("a message");
    for part in [
        "To: new@example.com",
        "Reply-To: alice@example.com",
        "Subject: Join Acme",
        "html body",
        "text body",
    ] {
        assert!(message.contains(part), "{part} is missing");
    }
}

#[tokio::test]
async fn a_relay_that_refuses_the_mail_is_an_error_so_the_queue_retries() {
    let relay = TestRelay::start(SENDER).await;
    let transport = EmailTransport::new(Some(relay.client()), no_ses());
    assert!(
        transport
            .send_email(&invite("other@example.com"))
            .await
            .is_err()
    );
}
