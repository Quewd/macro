use super::*;
use crate::domain::mailbox::schedule::POLL_INTERVALS;
use quewd_db_migrator::MACRO_DB_MIGRATIONS;

const LIMIT: u8 = 10;

async fn setup(db: &PgPool) -> (PgMailboxSync, Uuid) {
    let (repo, link) = super::super::test::fixture(db).await;
    sqlx::query!("UPDATE email_links SET provider='GMAIL' WHERE id=$1", link)
        .execute(db)
        .await
        .unwrap();
    (repo, link)
}

/// Moves the clock on for the inbox's upkeep.
async fn pass(db: &PgPool, seconds: u32) {
    sqlx::query!(
        "UPDATE email_gmail_watches SET next_poll_at = next_poll_at - make_interval(secs => $1),
            next_registration_at = next_registration_at - make_interval(secs => $1),
            expires_at = expires_at - make_interval(secs => $1)",
        f64::from(seconds)
    )
    .execute(db)
    .await
    .unwrap();
}

async fn claim(repo: &PgMailboxSync) -> Vec<DueGmailInbox> {
    repo.claim_due(LIMIT, WATCH_SCHEDULE).await.unwrap()
}

fn due(link_id: Uuid, register: bool) -> Vec<DueGmailInbox> {
    vec![DueGmailInbox { link_id, register }]
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_refused_inbox_is_polled_between_hourly_registrations(db: PgPool) {
    let (repo, link) = setup(&db).await;
    assert_eq!(claim(&repo).await, due(link, true));
    repo.refused(link, "Invalid topicName").await.unwrap();
    assert!(claim(&repo).await.is_empty());

    pass(&db, POLL_INTERVALS.unsubscribed).await;
    assert_eq!(claim(&repo).await, due(link, false));
    pass(&db, WATCH_SCHEDULE.retry).await;
    assert_eq!(claim(&repo).await, due(link, true));

    let row = sqlx::query!(
        "SELECT expires_at, last_error FROM email_gmail_watches WHERE link_id=$1",
        link
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert!(row.expires_at.is_none());
    assert_eq!(row.last_error.as_deref(), Some("Invalid topicName"));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_watched_inbox_is_polled_less_and_renewed_daily(db: PgPool) {
    let (repo, link) = setup(&db).await;
    claim(&repo).await;
    repo.refused(link, "outage").await.unwrap();
    let expires_at = Utc::now() + chrono::Duration::days(7);
    repo.registered(link, expires_at, WATCH_SCHEDULE)
        .await
        .unwrap();
    let error = sqlx::query_scalar!(
        "SELECT last_error FROM email_gmail_watches WHERE link_id=$1",
        link
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert!(error.is_none());

    // The first poll was set before the watch was accepted.
    pass(&db, POLL_INTERVALS.unsubscribed).await;
    assert_eq!(claim(&repo).await, due(link, false));
    pass(&db, POLL_INTERVALS.unsubscribed).await;
    assert!(claim(&repo).await.is_empty());
    pass(&db, POLL_INTERVALS.subscribed).await;
    assert_eq!(claim(&repo).await, due(link, false));
    pass(&db, WATCH_SCHEDULE.renewal).await;
    assert_eq!(claim(&repo).await, due(link, true));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn two_workers_never_take_the_same_inbox(db: PgPool) {
    let (repo, link) = setup(&db).await;
    for _ in 0..5 {
        let (first, second) = tokio::join!(claim(&repo), claim(&repo));
        assert_eq!(first.len() + second.len(), 1, "{first:?} {second:?}");
        assert_eq!([first, second].concat()[0].link_id, link);
        pass(&db, WATCH_SCHEDULE.renewal).await;
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn only_connected_gmail_inboxes_are_taken(db: PgPool) {
    let (repo, link) = setup(&db).await;
    for leave in [
        "UPDATE email_links SET provider='OUTLOOK' WHERE id=$1",
        "UPDATE email_links SET is_sync_active=false WHERE id=$1",
        "UPDATE email_links SET needs_reauth=true WHERE id=$1",
        "UPDATE email_links SET disconnect_requested_at=now() WHERE id=$1",
        "UPDATE email_links SET deleting_at=now() WHERE id=$1",
    ] {
        sqlx::query(leave).bind(link).execute(&db).await.unwrap();
        assert!(claim(&repo).await.is_empty(), "{leave}");
        sqlx::query(
            "UPDATE email_links SET provider='GMAIL', is_sync_active=true, needs_reauth=false,
                disconnect_requested_at=NULL, deleting_at=NULL WHERE id=$1",
        )
        .bind(link)
        .execute(&db)
        .await
        .unwrap();
    }
    assert_eq!(claim(&repo).await, due(link, true));
}
