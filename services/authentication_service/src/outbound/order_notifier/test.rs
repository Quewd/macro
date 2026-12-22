use notification::domain::models::NotificationExtEmail;

use super::*;
use crate::domain::marketplace_orders::{NoticeCopy, manual_reminder_copy};

fn notice(sender: Option<&str>, copy: NoticeCopy) -> OrderNotice {
    OrderNotice {
        order_id: Uuid::from_u128(7),
        key: if sender.is_some() {
            "requirements-reminder"
        } else {
            "brief-reminder:24h"
        }
        .into(),
        recipient_user_id: "macro|buyer@example.com".into(),
        sender_user_id: sender.map(str::to_owned),
        copy,
        path: "/app/orders/00000000-0000-0000-0000-000000000007".into(),
    }
}

#[test]
fn a_notice_links_to_the_order_and_keeps_one_id_per_order_key_and_person() {
    let reminder = notice(Some("macro|seller@example.com"), manual_reminder_copy());
    let (id, metadata) = notice_metadata(&reminder, "https://app.example.com");
    assert_eq!(
        metadata.url,
        "https://app.example.com/app/orders/00000000-0000-0000-0000-000000000007"
    );
    assert_eq!(metadata.key, "requirements-reminder");
    assert_eq!(notice_metadata(&reminder, "https://app.example.com").0, id);
    let other_person = OrderNotice {
        recipient_user_id: "macro|other@example.com".into(),
        ..reminder.clone()
    };
    assert_ne!(
        notice_metadata(&other_person, "https://app.example.com").0,
        id
    );

    let email = metadata.format_email();
    assert_eq!(email.subject, "Requirements reminder");
    assert!(
        email
            .body
            .contains("Please send your requirements so I can start this order.")
    );
    assert!(
        email
            .body
            .contains(r#"href="https://app.example.com/app/orders/"#)
    );
}

#[test]
fn email_text_is_escaped() {
    let copy = NoticeCopy {
        title: "Send your brief for <b>Ads</b>".into(),
        body: "a & b".into(),
    };
    let (_, metadata) = notice_metadata(&notice(None, copy), "https://app.example.com");
    let email = metadata.format_email();
    assert!(
        email
            .body
            .contains("Send your brief for &lt;b&gt;Ads&lt;/b&gt;")
    );
    assert!(email.body.contains("a &amp; b"));
}
