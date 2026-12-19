use super::*;
use uuid::Uuid;

fn notice() -> ReportNotice {
    ReportNotice {
        quip_id: Uuid::nil(),
        reporter_user_id: "macro|reporter".to_owned(),
        author_handle: "writer".to_owned(),
        excerpt: "<b>hello</b> & more".to_owned(),
        reason: "spam".to_owned(),
    }
}

#[test]
fn the_email_names_reporter_writer_reason_and_links_the_quip() {
    let (subject, html) = report_email(&notice(), "https://app.example/");
    assert_eq!(subject, "Quips report: a quip by @writer");
    assert!(html.contains("macro|reporter"));
    assert!(html.contains("@writer"));
    assert!(html.contains("Reason: spam"));
    assert!(
        html.contains("https://app.example/app/quips/post/00000000-0000-0000-0000-000000000000")
    );
}

#[test]
fn quip_text_cannot_inject_markup() {
    let (_, html) = report_email(&notice(), "https://app.example");
    assert!(html.contains("&lt;b&gt;hello&lt;/b&gt; &amp; more"));
    assert!(!html.contains("<b>hello"));
}

#[test]
fn a_report_without_a_reason_says_so() {
    let mut blank = notice();
    blank.reason.clear();
    assert!(
        report_email(&blank, "https://app.example")
            .1
            .contains("(none given)")
    );
}

#[tokio::test]
async fn one_report_sends_one_email_to_support() {
    let mut relay = ses_client::testing::TestRelay::start("mail@sender.example").await;
    let mail = SesClient::smtp(relay.client(), "mail@sender.example");
    send_report_with_origin(&mail, &notice(), "https://app.example").await;
    let message = relay.accepted().expect("the relay got the email");
    assert!(message.contains(&support_address()));
    assert!(message.contains("Quips report"));
    assert!(relay.accepted().is_none());
}

#[tokio::test]
async fn a_refusing_relay_does_not_panic_or_fail_the_report() {
    let relay = ses_client::testing::TestRelay::start("someone-else@sender.example").await;
    let mail = SesClient::smtp(relay.client(), "mail@sender.example");
    send_report_with_origin(&mail, &notice(), "https://app.example").await;
}
