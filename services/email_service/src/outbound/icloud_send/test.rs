use super::*;
use models_email::email::service::{address::ContactInfo, message::MessageToSend};

const ADDRESS: &str = "someone@example.com";

fn contact(email: &str) -> ContactInfo {
    ContactInfo {
        email: email.into(),
        name: None,
        photo_url: None,
    }
}

fn request() -> SendRequest {
    SendRequest {
        message_id: Some("send-1@example.com".into()),
        message: MessageToSend {
            db_id: None,
            provider_id: None,
            replying_to_id: None,
            provider_thread_id: None,
            thread_db_id: None,
            link_id: Uuid::nil(),
            subject: "Re: Plans for Friday".into(),
            to: Some(vec![contact("ada@example.com")]),
            cc: Some(vec![contact("bo@example.com")]),
            bcc: Some(vec![contact("cy@example.com")]),
            body_text: Some("Noon works.".into()),
            body_html: None,
            body_macro: None,
            attachments: None,
            headers_json: None,
            send_time: None,
        },
        from: contact(ADDRESS),
        parent_message_id: Some("msg-1@example.com".into()),
        references: Some(vec!["msg-0@example.com".into(), "msg-1@example.com".into()]),
    }
}

#[test]
fn a_blind_recipient_is_on_the_envelope_but_never_in_the_message() {
    let request = request();
    let mime = String::from_utf8(smtp_mime(&request).expect("mime")).expect("utf8");
    assert!(!mime.contains("cy@example.com"), "{mime}");
    assert!(mime.contains("bo@example.com"));
    assert_eq!(
        recipients(&request),
        vec!["ada@example.com", "bo@example.com", "cy@example.com"]
    );
}

#[test]
fn a_reply_joins_the_thread_sync_reads_it_into() {
    assert_eq!(
        thread_of(&request(), "send-1@example.com"),
        "msg-0@example.com"
    );
    let mut fresh = request();
    fresh.references = None;
    fresh.parent_message_id = None;
    assert_eq!(
        thread_of(&fresh, "send-1@example.com"),
        "send-1@example.com"
    );
}

mod live {
    use super::*;
    use crate::outbound::icloud_mailbox::IcloudLogins;
    use email_api_client::domain::models::{EmailApiError, ProviderId};
    use icloud_mail::{IcloudLogin, ImapEndpoint};
    use quewd_db_migrator::QUEWD_DB_MIGRATIONS;

    const PASSWORD: &str = "abcd-efgh-ijkl-mnop";

    struct FixedLogin;

    impl IcloudLogins for FixedLogin {
        async fn login(&self, _: MailboxKey) -> Result<IcloudLogin, EmailApiError> {
            IcloudLogin::new(ADDRESS, PASSWORD).map_err(|_| EmailApiError::AuthRequired)
        }
    }

    async fn icloud_link(db: &PgPool) -> Uuid {
        let link = quewd_uuid::generate_uuid_v7();
        sqlx::query!(
            r#"INSERT INTO email_links (id,macro_id,fusionauth_user_id,email_address,provider,grant_generation)
               VALUES ($1,$2,'owner',$3,'ICLOUD',1)"#,
            link,
            format!("macro|{ADDRESS}"),
            ADDRESS
        )
        .execute(db)
        .await
        .expect("link");
        link
    }

    struct LoginUnavailable;

    impl IcloudLogins for LoginUnavailable {
        async fn login(&self, _: MailboxKey) -> Result<IcloudLogin, EmailApiError> {
            Err(EmailApiError::Transient {
                message: "auth service down".into(),
            })
        }
    }

    /// Nothing before SMTP can leave a send unconfirmed: a missing inbox or an
    /// unreadable login fails preparation, which scheduled delivery retries
    /// or fails, and SMTP (here an address nothing listens on) is never asked.
    #[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
    async fn failures_before_smtp_are_preparation_failures(db: PgPool) {
        let sender = IcloudSender::new(
            IcloudMailboxGateway::with_endpoint(LoginUnavailable, ImapEndpoint::plain("127.0.0.1", 9)),
            SmtpEndpoint::plain("127.0.0.1", 9),
            db.clone(),
        );
        assert!(matches!(
            sender.prepare(Uuid::now_v7(), &request()).await,
            Err(EmailApiError::AuthRequired)
        ));
        let link = icloud_link(&db).await;
        let error = sender
            .prepare(link, &request())
            .await
            .err()
            .expect("the login is unavailable");
        assert!(matches!(error, EmailApiError::Transient { .. }));
        assert!(matches!(
            crate::outbound::scheduled_delivery::classify_preparation_error(error.into()),
            email::domain::scheduled_delivery::PreparationError::Retry(_)
        ));
    }

    /// GreenMail (see the proof's `smtp-live.txt`): SMTP on 3025, IMAP on
    /// 3143, a Sent folder flagged `\Sent` is not offered, so the copy goes
    /// to the created `Sent Messages`.
    #[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
    #[ignore = "needs the local GreenMail SMTP and IMAP servers on ports 3025 and 3143"]
    async fn a_sent_message_reaches_every_recipient_and_files_a_read_copy(db: PgPool) {
        let link = icloud_link(&db).await;
        let imap = ImapEndpoint::plain("127.0.0.1", 3143);
        let login = IcloudLogin::new(ADDRESS, PASSWORD).expect("login");
        let mut session = icloud_mail::open(&imap, &login).await.expect("imap");
        // Already there on a second run.
        let _ = session.create(SENT_FALLBACK).await;
        let sender = IcloudSender::new(
            IcloudMailboxGateway::with_endpoint(FixedLogin, imap.clone()),
            SmtpEndpoint::plain("127.0.0.1", 3025),
            db.clone(),
        );
        let mut request = request();
        request.message_id = Some(format!("{}@example.com", Uuid::now_v7()));
        let message_id = request.message_id.clone().expect("id");
        let sent = sender.send(link, &request).await.expect("sent");
        assert_eq!(sent.provider_thread_id, "msg-0@example.com");
        let reference =
            MessageRef::decode(&ProviderId::new(sent.provider_message_id.clone()).expect("id"))
                .expect("a filed copy");
        assert_eq!(reference.folder, SENT_FALLBACK);
        let found = sender
            .find_sent(link, &message_id, &sent.provider_thread_id)
            .await
            .expect("lookup")
            .expect("found");
        assert_eq!(found.provider_message_id, sent.provider_message_id);
        // The blind recipient got it, without seeing themselves listed.
        // GreenMail makes a recipient's password their address.
        let blind = IcloudLogin::new("cy@example.com", "cy@example.com").expect("login");
        let mut inbox = icloud_mail::open(&imap, &blind).await.expect("blind inbox");
        mailbox::examine(&mut inbox, "INBOX").await.expect("inbox");
        let uid = mailbox::find_by_message_id(&mut inbox, &message_id)
            .await
            .expect("search")
            .expect("delivered to the blind recipient");
        let copy = mailbox::fetch(&mut inbox, uid)
            .await
            .expect("fetch")
            .expect("copy");
        let source = String::from_utf8_lossy(&copy.source);
        assert!(!source.contains("cy@example.com"), "{source}");
    }
}
