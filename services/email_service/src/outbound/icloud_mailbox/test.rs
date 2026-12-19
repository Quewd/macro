use super::*;

const ADDRESS: &str = "someone@example.com";

fn inbox() -> ProviderId {
    ProviderId::new("INBOX").expect("id")
}

fn uids_of(page: &MailboxChangePage) -> Vec<u32> {
    page.changed
        .iter()
        .map(|id| MessageRef::decode(id).expect("ref").uid)
        .collect()
}

fn token(position: &StreamPosition) -> StreamToken {
    match position {
        StreamPosition::Continue(token) | StreamPosition::Checkpoint(token) => token.clone(),
    }
}

fn position(page: &MailboxChangePage) -> Position {
    Position::decode(&token(&page.position)).expect("position")
}

#[test]
fn a_first_round_lists_every_uid_then_checkpoints_at_the_highest() {
    let uids: Vec<u32> = (1..=250).collect();
    let first = plan_page(&inbox(), 7, None, RoundStart::Unordered, &uids).expect("page");
    assert_eq!(uids_of(&first), (1..=200).collect::<Vec<_>>());
    assert!(matches!(first.position, StreamPosition::Continue(_)));
    let second = plan_page(
        &inbox(),
        7,
        Some(position(&first)),
        RoundStart::Unordered,
        &uids,
    )
    .expect("page");
    assert_eq!(uids_of(&second), (201..=250).collect::<Vec<_>>());
    assert!(matches!(second.position, StreamPosition::Checkpoint(_)));
    assert_eq!(position(&second).base, 250);
}

#[test]
fn a_newest_first_round_lists_the_newest_page_first_and_still_reaches_the_oldest() {
    let uids: Vec<u32> = (1..=250).collect();
    let first = plan_page(&inbox(), 7, None, RoundStart::NewestFirst, &uids).expect("page");
    assert_eq!(uids_of(&first).first(), Some(&250));
    assert_eq!(uids_of(&first).len(), PAGE_SIZE);
    let second = plan_page(
        &inbox(),
        7,
        Some(position(&first)),
        RoundStart::Unordered,
        &uids,
    )
    .expect("page");
    assert_eq!(uids_of(&second), (1..=50).rev().collect::<Vec<_>>());
    assert_eq!(position(&second).base, 250);
}

#[test]
fn the_next_round_lists_only_mail_that_arrived_after_the_checkpoint() {
    let checkpoint = Position {
        uid_validity: 7,
        base: 250,
        round: None,
        recent: Vec::new(),
    };
    let page = plan_page(
        &inbox(),
        7,
        Some(checkpoint),
        RoundStart::Unordered,
        &[251, 252],
    )
    .expect("page");
    assert_eq!(uids_of(&page), vec![251, 252]);
    assert_eq!(position(&page).base, 252);
}

#[test]
fn an_empty_round_keeps_its_checkpoint() {
    let checkpoint = Position {
        uid_validity: 7,
        base: 40,
        round: None,
        recent: Vec::new(),
    };
    let page = plan_page(&inbox(), 7, Some(checkpoint), RoundStart::Unordered, &[]).expect("page");
    assert!(page.changed.is_empty());
    assert_eq!(position(&page).base, 40);
}

#[test]
fn a_new_uid_epoch_restarts_the_folder() {
    let stale = Position {
        uid_validity: 7,
        base: 40,
        round: None,
        recent: Vec::new(),
    };
    assert_eq!(
        plan_page(&inbox(), 8, Some(stale), RoundStart::Unordered, &[1]).err(),
        Some(EmailApiError::OutdatedCursor)
    );
}

#[test]
fn a_message_id_names_its_folder_epoch_and_uid() {
    let reference = MessageRef {
        folder: "Sent Messages".into(),
        uid_validity: 9,
        uid: 31,
    };
    let id = reference.encode().expect("id");
    assert_eq!(MessageRef::decode(&id), Some(reference));
    assert_eq!(
        MessageRef::decode(&ProviderId::new("AAMk").expect("id")),
        None
    );
}

fn folders() -> Vec<MailFolder> {
    catalog(vec![
        mailbox::Folder {
            name: "INBOX".into(),
            parent: None,
            folder_use: FolderUse::Inbox,
        },
        mailbox::Folder {
            name: "Sent Messages".into(),
            parent: None,
            folder_use: FolderUse::Sent,
        },
    ])
    .expect("catalog")
}

const REPLY: &str = "From: Ada Example <ada@example.com>\r\n\
To: someone@example.com, Bo <bo@example.com>\r\n\
Subject: Re: Plans\r\n\
Date: Tue, 1 Dec 2026 10:00:00 +0000\r\n\
Message-ID: <reply-1@example.com>\r\n\
In-Reply-To: <parent-1@example.com>\r\n\
References: <root-1@example.com> <parent-1@example.com>\r\n\
MIME-Version: 1.0\r\n\
Content-Type: multipart/mixed; boundary=\"b\"\r\n\
\r\n\
--b\r\n\
Content-Type: text/plain; charset=utf-8\r\n\
\r\n\
See you at noon.\r\n\
--b\r\n\
Content-Type: application/pdf\r\n\
Content-Disposition: attachment; filename=\"plan.pdf\"\r\n\
\r\n\
JVBERi0=\r\n\
--b--\r\n";

fn fetched(source: &str, seen: bool) -> FetchedMessage {
    FetchedMessage {
        seen,
        flagged: false,
        draft: false,
        internal_date: None,
        source: source.as_bytes().to_vec(),
    }
}

fn read(folder: &str, source: &str, seen: bool) -> MailboxMessage {
    let reference = MessageRef {
        folder: folder.into(),
        uid_validity: 7,
        uid: 3,
    };
    let id = reference.encode().expect("id");
    normalize(
        &fetched(source, seen),
        &id,
        &reference,
        Uuid::nil(),
        ADDRESS,
        &folders(),
    )
    .expect("normalized")
}

#[test]
fn an_inbox_reply_reads_as_received_mail_in_its_thread() {
    let message = read("INBOX", REPLY, false);
    let content = &message.content.message;
    assert_eq!(content.subject.as_deref(), Some("Re: Plans"));
    assert_eq!(
        content.from.as_ref().map(|from| from.email.as_str()),
        Some("ada@example.com")
    );
    assert_eq!(content.to.len(), 2);
    assert_eq!(
        content.provider_thread_id.as_deref(),
        Some("root-1@example.com")
    );
    assert_eq!(content.global_id.as_deref(), Some("reply-1@example.com"));
    assert_eq!(
        content.body_text.as_deref().map(str::trim),
        Some("See you at noon.")
    );
    assert!(content.has_attachments);
    assert!(!content.is_sent);
    assert!(message.state.in_inbox && !message.state.is_read);
    assert!(content.sent_at.is_some());
}

#[test]
fn mail_from_the_mailbox_itself_reads_as_sent() {
    let own = REPLY.replace("Ada Example <ada@example.com>", ADDRESS);
    let message = read("Sent Messages", &own, true);
    assert!(message.content.message.is_sent);
    assert!(!message.state.in_inbox && message.state.is_read);
}

/// A local GreenMail server with the mailbox `someone@example.com` and two
/// messages, the second replying to the first (see the proof's
/// `imap-live.txt` for the setup).
const LOCAL_IMAP_PORT: u16 = 3143;
const LOCAL_PASSWORD: &str = "abcd-efgh-ijkl-mnop";

struct FixedLogin(&'static str);

impl IcloudLogins for FixedLogin {
    async fn login(&self, _mailbox: MailboxKey) -> Result<IcloudLogin, EmailApiError> {
        IcloudLogin::new(ADDRESS, self.0).map_err(|_| EmailApiError::AuthRequired)
    }
}

fn key() -> MailboxKey {
    MailboxKey {
        link_id: Uuid::now_v7(),
        sync_generation: 1,
        grant_generation: 1,
    }
}

#[tokio::test]
#[ignore = "needs the local GreenMail IMAP server on port 3143"]
async fn a_real_imap_mailbox_syncs_through_the_gateway() {
    let gateway = IcloudMailboxGateway::with_endpoint(
        FixedLogin(LOCAL_PASSWORD),
        ImapEndpoint::plain("127.0.0.1", LOCAL_IMAP_PORT),
    );
    let mailbox = key();
    let MailFolderCatalog::Folders(folders) = gateway.folders(mailbox).await.expect("folders")
    else {
        panic!("no mailbox");
    };
    let inbox = folders
        .iter()
        .find(|folder| folder.role == FolderRole::Inbox)
        .expect("an inbox");
    let page = gateway
        .changes(mailbox, &inbox.id, None, RoundStart::NewestFirst)
        .await
        .expect("changes");
    assert_eq!(page.changed.len(), 2);
    assert!(matches!(page.position, StreamPosition::Checkpoint(_)));
    let newest = gateway
        .message(mailbox, &page.changed[0], &folders)
        .await
        .expect("message")
        .expect("present");
    let content = &newest.content.message;
    assert_eq!(content.subject.as_deref(), Some("Re: Plans for Friday"));
    assert_eq!(
        content.provider_thread_id.as_deref(),
        Some("msg-0@example.com")
    );
    assert!(newest.state.in_inbox && !newest.state.is_read);
    let again = gateway
        .changes(
            mailbox,
            &inbox.id,
            Some(&token(&page.position)),
            RoundStart::Unordered,
        )
        .await
        .expect("next round");
    assert!(again.changed.is_empty());
}

#[tokio::test]
#[ignore = "needs the local GreenMail IMAP server on port 3143"]
async fn a_revoked_app_password_asks_for_reauthorization() {
    let gateway = IcloudMailboxGateway::with_endpoint(
        FixedLogin("wxyz-wxyz-wxyz-wxyz"),
        ImapEndpoint::plain("127.0.0.1", LOCAL_IMAP_PORT),
    );
    assert_eq!(
        gateway.folders(key()).await.err(),
        Some(EmailApiError::AuthRequired)
    );
}

#[test]
fn commands_write_flags_and_folder_moves_but_no_categories() {
    assert_eq!(
        imap_write(&MessageAction::SetRead(true)).unwrap(),
        ImapWrite::Flag(StoredFlag::Seen, true)
    );
    assert_eq!(
        imap_write(&MessageAction::SetFlagged(false)).unwrap(),
        ImapWrite::Flag(StoredFlag::Flagged, false)
    );
    assert_eq!(
        imap_write(&MessageAction::MoveToFolder(
            ProviderId::new("Archive".to_owned()).unwrap()
        ))
        .unwrap(),
        ImapWrite::Move("Archive".into())
    );
    for refused in [MessageAction::Archive, MessageAction::SetTags(vec!["Red".into()])] {
        assert!(matches!(
            imap_write(&refused),
            Err(EmailApiError::Permanent { .. })
        ));
    }
}

#[test]
fn a_message_in_trash_reads_as_trashed_for_commands() {
    let flags = mailbox::Flags {
        seen: true,
        flagged: false,
        draft: false,
    };
    let folders = catalog(vec![mailbox::Folder {
        name: "Deleted Messages".into(),
        parent: None,
        folder_use: FolderUse::Trash,
    }])
    .expect("catalog");
    let trash = folders[0].clone();
    let organization = organization(&flags, trash.id.clone(), &folders);
    assert!(organization.state.in_trash && organization.state.is_read);
    assert!(!organization.state.in_inbox && !organization.state.is_flagged);
    assert_eq!(organization.folder_id, Some(trash.id));
}

/// Counts refusals reported back to the store.
#[derive(Default)]
struct CountingLogin(std::sync::atomic::AtomicUsize);

impl IcloudLogins for CountingLogin {
    async fn login(&self, _mailbox: MailboxKey) -> Result<IcloudLogin, EmailApiError> {
        IcloudLogin::new(ADDRESS, "wxyz-wxyz-wxyz-wxyz").map_err(|_| EmailApiError::AuthRequired)
    }
    async fn refused(&self, _mailbox: MailboxKey) {
        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    }
}

#[tokio::test]
#[ignore = "needs the local GreenMail IMAP server on port 3143"]
async fn a_refused_login_marks_the_mailbox_for_reconnection() {
    let gateway = IcloudMailboxGateway::with_endpoint(
        CountingLogin::default(),
        ImapEndpoint::plain("127.0.0.1", LOCAL_IMAP_PORT),
    );
    assert_eq!(
        gateway.folders(key()).await.err(),
        Some(EmailApiError::AuthRequired)
    );
    assert_eq!(
        gateway.logins.0.load(std::sync::atomic::Ordering::SeqCst),
        1
    );
}

#[tokio::test]
#[ignore = "needs the local GreenMail IMAP server on port 3143"]
async fn read_and_star_write_back_as_imap_flags() {
    let gateway = IcloudMailboxGateway::with_endpoint(
        FixedLogin(LOCAL_PASSWORD),
        ImapEndpoint::plain("127.0.0.1", LOCAL_IMAP_PORT),
    );
    let mailbox = key();
    let MailFolderCatalog::Folders(folders) = gateway.folders(mailbox).await.expect("folders")
    else {
        panic!("no mailbox");
    };
    let inbox = folders
        .iter()
        .find(|folder| folder.role == FolderRole::Inbox)
        .expect("an inbox");
    let page = gateway
        .changes(mailbox, &inbox.id, None, RoundStart::Unordered)
        .await
        .expect("changes");
    // The oldest message: the other live tests read the newest.
    let id = page.changed.first().expect("a message").clone();
    let before = gateway
        .organization(mailbox, &id, &folders)
        .await
        .expect("organization")
        .expect("present");
    assert!(before.state.in_inbox);
    let set = |action| {
        let gateway = gateway.clone();
        let id = id.clone();
        async move { gateway.apply(mailbox, &id, &action, None).await }
    };
    let receipt = set(MessageAction::SetRead(!before.state.is_read))
        .await
        .expect("read");
    assert_eq!(receipt.id, id);
    set(MessageAction::SetFlagged(!before.state.is_flagged))
        .await
        .expect("star");
    let after = gateway
        .organization(mailbox, &id, &folders)
        .await
        .expect("organization")
        .expect("present");
    assert_eq!(after.state.is_read, !before.state.is_read);
    assert_eq!(after.state.is_flagged, !before.state.is_flagged);
    set(MessageAction::SetRead(before.state.is_read))
        .await
        .expect("restore read");
    set(MessageAction::SetFlagged(before.state.is_flagged))
        .await
        .expect("restore star");
}

#[tokio::test]
#[ignore = "needs the local GreenMail IMAP server on port 3143"]
async fn a_star_made_elsewhere_reaches_the_next_round() {
    let gateway = IcloudMailboxGateway::with_endpoint(
        FixedLogin(LOCAL_PASSWORD),
        ImapEndpoint::plain("127.0.0.1", LOCAL_IMAP_PORT),
    );
    let mailbox = key();
    let MailFolderCatalog::Folders(folders) = gateway.folders(mailbox).await.expect("folders")
    else {
        panic!("no mailbox");
    };
    let inbox = folders
        .iter()
        .find(|folder| folder.role == FolderRole::Inbox)
        .expect("an inbox");
    let round = |at: Option<StreamToken>| {
        let gateway = gateway.clone();
        let inbox = inbox.id.clone();
        async move {
            gateway
                .changes(mailbox, &inbox, at.as_ref(), RoundStart::Unordered)
                .await
                .expect("changes")
        }
    };
    let first = round(None).await;
    let id = first.changed.first().expect("a message").clone();
    // The second round records what the recheck compares against.
    let second = round(Some(token(&first.position))).await;
    assert!(second.changed.is_empty() && second.removed.is_empty());

    let before = gateway
        .organization(mailbox, &id, &folders)
        .await
        .expect("organization")
        .expect("present");
    gateway
        .apply(mailbox, &id, &MessageAction::SetFlagged(!before.state.is_flagged), None)
        .await
        .expect("star");
    let third = round(Some(token(&second.position))).await;
    gateway
        .apply(mailbox, &id, &MessageAction::SetFlagged(before.state.is_flagged), None)
        .await
        .expect("restore star");
    assert_eq!(third.changed, vec![id]);
    assert!(third.removed.is_empty());
}

#[tokio::test]
#[ignore = "needs the local GreenMail IMAP server on port 3143"]
async fn an_archived_message_is_found_again_in_the_archive_folder() {
    let login = IcloudLogin::new(ADDRESS, LOCAL_PASSWORD).expect("login");
    let endpoint = ImapEndpoint::plain("127.0.0.1", LOCAL_IMAP_PORT);
    let mut session = icloud_mail::open(&endpoint, &login).await.expect("session");
    // GreenMail starts with an inbox only; iCloud has an Archive folder.
    let _ = session.create("Archive").await;
    let source = "From: Ada Example <ada@example.com>\r\nTo: someone@example.com\r\n\
        Subject: Archive me\r\nMessage-ID: <archive-me@example.com>\r\n\r\nDone.\r\n";
    mailbox::append_seen(&mut session, "INBOX", source.as_bytes())
        .await
        .expect("append");
    let state = mailbox::examine(&mut session, "INBOX").await.expect("inbox");
    let uid = mailbox::find_by_message_id(&mut session, "archive-me@example.com")
        .await
        .expect("search")
        .expect("appended");
    let id = MessageRef {
        folder: "INBOX".into(),
        uid_validity: state.uid_validity,
        uid,
    }
    .encode()
    .expect("id");

    let gateway = IcloudMailboxGateway::with_endpoint(FixedLogin(LOCAL_PASSWORD), endpoint);
    let mailbox = key();
    let MailFolderCatalog::Folders(folders) = gateway.folders(mailbox).await.expect("folders")
    else {
        panic!("no mailbox");
    };
    let archive = folders
        .iter()
        .find(|folder| folder.name == "Archive")
        .expect("the archive folder")
        .id
        .clone();
    let receipt = gateway
        .apply(mailbox, &id, &MessageAction::MoveToFolder(archive.clone()), None)
        .await
        .expect("move");
    assert_ne!(receipt.id, id);
    let moved = MessageRef::decode(&receipt.id).expect("an IMAP id");
    assert_eq!(moved.folder, "Archive");
    assert!(
        gateway
            .organization(mailbox, &id, &folders)
            .await
            .expect("old")
            .is_none(),
        "the inbox copy is gone"
    );
    let there = gateway
        .organization(mailbox, &receipt.id, &folders)
        .await
        .expect("new")
        .expect("found in the archive");
    assert_eq!(there.folder_id, Some(archive.clone()));
    assert!(!there.state.in_inbox && there.state.is_read);
    // A move of a message that is already gone finds nothing to move.
    assert_eq!(
        gateway
            .apply(mailbox, &id, &MessageAction::MoveToFolder(archive), None)
            .await
            .err(),
        Some(EmailApiError::NotFound)
    );

    // Leave the mailbox as the other live tests expect it: two inbox messages.
    mailbox::select(&mut session, "Archive").await.expect("archive");
    let _: Vec<_> = futures::TryStreamExt::try_collect(
        session
            .uid_store(moved.uid.to_string(), "+FLAGS.SILENT (\\Deleted)")
            .await
            .expect("delete"),
    )
    .await
    .expect("deleted");
    let _: Vec<_> = futures::TryStreamExt::try_collect(session.expunge().await.expect("expunge"))
        .await
        .expect("expunged");
}

mod engine {
    use super::*;
    use email::domain::mailbox::MailboxSyncService;
    use email::domain::models::UserProvider;
    use email::outbound::mailbox_pg::PgMailboxSync;
    use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
    use sqlx::PgPool;
    use std::sync::Mutex as StdMutex;

    async fn link(db: &PgPool, provider: &str) -> Uuid {
        let link = quewd_uuid::generate_uuid_v7();
        sqlx::query!(
            r#"
            INSERT INTO email_links (id,macro_id,fusionauth_user_id,email_address,provider,grant_generation)
            VALUES ($1,$2,'owner',$3,$4::text::email_user_provider_enum,1)
        "#,
            link,
            format!("macro|{link}@example.com"),
            format!("{link}@example.com"),
            provider
        )
        .execute(db)
        .await
        .expect("link");
        sqlx::query!(
            r#"
            INSERT INTO email_sync_streams (id,link_id,generation,kind,scope_id)
            VALUES ($1,$2,1,'folder_catalog','mail')
        "#,
            quewd_uuid::generate_uuid_v7(),
            link
        )
        .execute(db)
        .await
        .expect("catalog stream");
        link
    }

    /// Answers every catalog with no folders, recording which mailbox asked.
    #[derive(Clone, Default)]
    struct Recorder(Arc<StdMutex<Vec<Uuid>>>);

    impl MailboxGateway for Recorder {
        async fn folders(&self, mailbox: MailboxKey) -> Result<MailFolderCatalog, EmailApiError> {
            self.0.lock().expect("lock").push(mailbox.link_id);
            Ok(MailFolderCatalog::Folders(Vec::new()))
        }
        async fn changes(
            &self,
            _: MailboxKey,
            _: &ProviderId,
            _: Option<&StreamToken>,
            _: RoundStart,
        ) -> Result<MailboxChangePage, EmailApiError> {
            Err(EmailApiError::NotFound)
        }
        async fn message(
            &self,
            _: MailboxKey,
            _: &ProviderId,
            _: &[MailFolder],
        ) -> Result<Option<MailboxMessage>, EmailApiError> {
            Ok(None)
        }
        async fn admitted_requests(&self, _: MailboxKey) -> Option<u64> {
            None
        }
    }

    async fn discovered(db: &PgPool, repo: PgMailboxSync) -> Vec<Uuid> {
        let gateway = Recorder::default();
        let service = MailboxSyncService::new(repo.clone(), gateway.clone(), gateway.clone(), repo);
        while service.discover_once().await.expect("discover") {}
        let _ = db;
        let seen = gateway.0.lock().expect("lock").clone();
        seen
    }

    #[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
    async fn each_engine_reads_only_its_own_providers_mailboxes(db: PgPool) {
        let outlook = link(&db, "OUTLOOK").await;
        let icloud = link(&db, "ICLOUD").await;
        let icloud_engine = PgMailboxSync::new(db.clone()).for_provider(UserProvider::Icloud);
        assert_eq!(discovered(&db, icloud_engine).await, vec![icloud]);
        assert_eq!(
            discovered(&db, PgMailboxSync::new(db.clone())).await,
            vec![outlook]
        );
    }

    #[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
    #[ignore = "needs the local GreenMail IMAP server on port 3143"]
    async fn mail_in_a_real_imap_inbox_lands_in_the_icloud_inbox(db: PgPool) {
        let link = link(&db, "ICLOUD").await;
        let repo = PgMailboxSync::new(db.clone()).for_provider(UserProvider::Icloud);
        let gateway = IcloudMailboxGateway::with_endpoint(
            FixedLogin(LOCAL_PASSWORD),
            ImapEndpoint::plain("127.0.0.1", LOCAL_IMAP_PORT),
        );
        let service = MailboxSyncService::new(repo.clone(), gateway.clone(), gateway.clone(), repo);
        while service.discover_once().await.expect("discover") {}
        loop {
            let enumerated = service.enumerate_once().await.expect("enumerate");
            let mut reconciled = false;
            while service.reconcile_once().await.expect("reconcile") {
                reconciled = true;
            }
            if !enumerated && !reconciled {
                break;
            }
        }
        let rows = sqlx::query!(
            r#"SELECT subject, provider_thread_id, is_read, is_sent
               FROM email_messages WHERE link_id = $1 ORDER BY subject"#,
            link
        )
        .fetch_all(&db)
        .await
        .expect("messages");
        let subjects: Vec<_> = rows.iter().map(|row| row.subject.clone()).collect();
        assert_eq!(
            subjects,
            vec![
                Some("Plans for Friday".to_owned()),
                Some("Re: Plans for Friday".to_owned())
            ]
        );
        assert!(rows.iter().all(|row| {
            row.provider_thread_id.as_deref() == Some("msg-0@example.com")
                && !row.is_read
                && !row.is_sent
        }));
    }
}

fn flagged(uid: u32, seen: bool, flagged: bool) -> (u32, mailbox::Flags) {
    (
        uid,
        mailbox::Flags {
            seen,
            flagged,
            draft: false,
        },
    )
}

#[test]
fn a_new_round_rereads_recent_mail_for_reads_stars_and_deletions() {
    // The last round saw 98 unread, 99 unread, 100 starred.
    let before = recent_flags(&[
        flagged(98, false, false),
        flagged(99, false, false),
        flagged(100, false, true),
    ]);
    // Since then the phone read 98, unstarred 100 and deleted 99.
    let now = [flagged(98, true, false), flagged(100, false, false)];
    let found = recheck(&before, 1, &now);
    assert_eq!(found.changed, vec![98, 100]);
    assert_eq!(found.removed, vec![99]);
    assert_eq!(found.recent, recent_flags(&now));

    // Only the window is compared: mail below it is not called deleted.
    let narrower = recheck(&before, 100, &[flagged(100, false, true)]);
    assert!(narrower.removed.is_empty());
    assert!(narrower.changed.is_empty());
}

#[test]
fn the_recheck_rides_along_every_page_of_the_round() {
    let checkpoint = Position {
        uid_validity: 7,
        base: 100,
        round: None,
        recent: recent_flags(&[flagged(100, true, false)]),
    };
    let page = plan_page(&inbox(), 7, Some(checkpoint), RoundStart::Unordered, &[101])
        .expect("page");
    assert_eq!(position(&page).recent, recent_flags(&[flagged(100, true, false)]));
}

const WITH_ATTACHMENT: &str = "From: someone@example.com\r\n\
To: other@example.com\r\n\
Subject: Plans\r\n\
MIME-Version: 1.0\r\n\
Content-Type: multipart/mixed; boundary=\"b\"\r\n\
\r\n\
--b\r\n\
Content-Type: text/plain\r\n\
\r\n\
See the plan.\r\n\
--b\r\n\
Content-Type: application/pdf; name=\"plan.pdf\"\r\n\
Content-Disposition: attachment; filename=\"plan.pdf\"\r\n\
Content-Transfer-Encoding: base64\r\n\
\r\n\
JVBERi0xLjQK\r\n\
--b--\r\n";

#[test]
fn attachments_are_listed_and_read_back_by_part() {
    let mail = mailparse::parse_mail(WITH_ATTACHMENT.as_bytes()).expect("parses");
    let listed = attachments(&mail);
    assert_eq!(listed.len(), 1);
    let only = &listed[0];
    assert_eq!(only.filename.as_deref(), Some("plan.pdf"));
    assert_eq!(only.mime_type.as_deref(), Some("application/pdf"));
    assert_eq!(only.provider_id.as_deref(), Some("part-1"));
    assert_eq!(
        attachment_bytes(WITH_ATTACHMENT.as_bytes(), "part-1").as_deref(),
        Some(b"%PDF-1.4\n".as_slice())
    );
    // The body is not an attachment, and an unknown part is not found.
    assert_eq!(attachment_bytes(WITH_ATTACHMENT.as_bytes(), "part-0"), None);
    assert_eq!(attachment_bytes(WITH_ATTACHMENT.as_bytes(), "part-9"), None);
}
