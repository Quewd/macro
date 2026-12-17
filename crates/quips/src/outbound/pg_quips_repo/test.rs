use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use sqlx::PgPool;
use uuid::Uuid;

use super::PgQuipsRepo;
use crate::domain::{
    models::{FeedTab, ProfileUpdate, QuipsError},
    service::QuipsService,
};

const ANA: &str = "macro|ana.secret@example.com";
const BEN: &str = "macro|ben.secret@example.com";

async fn account(pool: &PgPool, id: &str, name: Option<(&str, &str)>) {
    let macro_user_id = Uuid::now_v7();
    sqlx::query(
        "INSERT INTO macro_user (id, username, email, stripe_customer_id) VALUES ($1, $2, $2, $2)",
    )
    .bind(macro_user_id)
    .bind(id)
    .execute(pool)
    .await
    .expect("macro_user");
    sqlx::query(r#"INSERT INTO "User" (id, email, macro_user_id) VALUES ($1, $1, $2)"#)
        .bind(id)
        .bind(macro_user_id)
        .execute(pool)
        .await
        .expect("user");
    if let Some((first, last)) = name {
        sqlx::query(
            "INSERT INTO macro_user_info (macro_user_id, first_name, last_name) VALUES ($1, $2, $3)",
        )
        .bind(macro_user_id)
        .bind(first)
        .bind(last)
        .execute(pool)
        .await
        .expect("info");
    }
}

async fn setup(pool: &PgPool) -> QuipsService<PgQuipsRepo> {
    account(pool, ANA, Some(("Ana", "Lee"))).await;
    account(pool, BEN, None).await;
    QuipsService::new(PgQuipsRepo::new(pool.clone()))
}

/// The must-not-break: one account, one profile, and nothing the community
/// reads about someone else's quips carries their email address.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn one_profile_per_account_and_no_email_in_the_feed(pool: PgPool) {
    let quips = setup(&pool).await;
    let (a, b, c) = tokio::join!(
        quips.profile(BEN, "me"),
        quips.profile(BEN, "me"),
        quips.profile(ANA, BEN),
    );
    let id = a.unwrap().id;
    assert_eq!(b.unwrap().id, id);
    assert_eq!(c.unwrap().id, id);
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM quip_profile WHERE user_id = $1")
        .bind(BEN)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 1);

    let posted = quips.post(BEN, "hello", None).await.unwrap();
    quips.post(BEN, "and again", Some(posted.id)).await.unwrap();
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    let thread = quips.thread(ANA, posted.id).await.unwrap();
    let theirs = quips.profile_quips(ANA, BEN, None).await.unwrap();
    let profile = quips.profile(ANA, "me").await.unwrap();
    let ben = quips
        .profile(ANA, &theirs.quips[0].author.handle)
        .await
        .unwrap();
    for json in [profile, ben].map(|p| serde_json::to_string(&p).unwrap()) {
        assert!(!json.contains("example.com"), "email leaked: {json}");
    }
    for json in [
        serde_json::to_string(&feed).unwrap(),
        serde_json::to_string(&thread).unwrap(),
        serde_json::to_string(&theirs).unwrap(),
    ] {
        assert!(json.contains("hello") || json.contains("and again"));
        assert!(!json.contains("ben.secret"), "email leaked: {json}");
        assert!(!json.contains("example.com"), "email leaked: {json}");
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn profiles_are_named_from_the_account(pool: PgPool) {
    let quips = setup(&pool).await;
    let ana = quips.profile(ANA, "me").await.unwrap();
    assert_eq!(
        (ana.handle.as_str(), ana.name.as_str()),
        ("analee", "Ana Lee")
    );
    assert!(ana.is_me);
    let ben = quips.profile(ANA, BEN).await.unwrap();
    assert!(ben.handle.starts_with("member_"), "{}", ben.handle);
    assert_eq!(ben.name, ben.handle);
    assert!(!ben.is_me);
    assert!(matches!(
        quips.profile(ANA, "macro|nobody@example.com").await,
        Err(QuipsError::NotFound)
    ));

    // A second Ana Lee gets a handle of her own.
    account(&pool, "macro|ana2@example.com", Some(("Ana", "Lee"))).await;
    let other = quips.profile("macro|ana2@example.com", "me").await.unwrap();
    assert!(other.handle.starts_with("analee_"), "{}", other.handle);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn post_reply_like_delete(pool: PgPool) {
    let quips = setup(&pool).await;
    let first = quips.post(ANA, "  first\u{202E}  ", None).await.unwrap();
    assert_eq!(first.body, "first");
    assert!(matches!(
        quips.post(ANA, "   ", None).await,
        Err(QuipsError::Invalid(_))
    ));
    assert!(matches!(
        quips.post(ANA, &"é".repeat(281), None).await,
        Err(QuipsError::Invalid(_))
    ));
    quips.post(ANA, &"é".repeat(280), None).await.unwrap();

    let reply = quips.post(BEN, "a reply", Some(first.id)).await.unwrap();
    quips.like(BEN, first.id, true).await.unwrap();
    let liked = quips.like(BEN, first.id, true).await.unwrap();
    assert_eq!(
        (liked.like_count, liked.reply_count, liked.liked_by_me),
        (1, 1, true)
    );

    let thread = quips.thread(ANA, first.id).await.unwrap();
    assert_eq!(thread.replies.len(), 1);
    assert!(!thread.quip.liked_by_me && thread.quip.is_mine);
    let up = quips.thread(ANA, reply.id).await.unwrap();
    assert_eq!(up.parent.map(|p| p.id), Some(first.id));
    // Replies stay out of the feed.
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert!(feed.quips.iter().all(|q| q.parent_id.is_none()));

    assert_eq!(
        quips.like(BEN, first.id, false).await.unwrap().like_count,
        0
    );
    assert!(matches!(
        quips.delete(BEN, first.id).await,
        Err(QuipsError::NotFound)
    ));
    quips.delete(ANA, first.id).await.unwrap();
    assert!(matches!(
        quips.thread(ANA, first.id).await,
        Err(QuipsError::NotFound)
    ));
    assert!(matches!(
        quips.like(BEN, first.id, true).await,
        Err(QuipsError::NotFound)
    ));
    assert!(matches!(
        quips.post(BEN, "late", Some(first.id)).await,
        Err(QuipsError::NotFound)
    ));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn following_and_pages(pool: PgPool) {
    let quips = setup(&pool).await;
    for n in 0..31 {
        quips.post(BEN, &format!("ben {n}"), None).await.unwrap();
    }
    let none = quips.feed(ANA, FeedTab::Following, None).await.unwrap();
    assert!(none.quips.is_empty() && none.next_cursor.is_none());

    let first = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert_eq!(first.quips.len(), 30);
    assert_eq!(first.quips[0].body, "ben 30");
    let rest = quips
        .feed(ANA, FeedTab::Latest, first.next_cursor)
        .await
        .unwrap();
    assert_eq!(rest.quips.len(), 1);
    assert!(rest.next_cursor.is_none());

    let ben = quips.profile(BEN, "me").await.unwrap();
    quips.follow(ANA, &ben.handle, true).await.unwrap();
    let followed = quips.follow(ANA, &ben.handle, true).await.unwrap();
    assert_eq!(
        (followed.follower_count, followed.followed_by_me),
        (1, true)
    );
    assert_eq!(
        quips
            .feed(ANA, FeedTab::Following, None)
            .await
            .unwrap()
            .quips
            .len(),
        30
    );
    let dropped = quips.follow(ANA, &ben.handle, false).await.unwrap();
    assert_eq!((dropped.follower_count, dropped.followed_by_me), (0, false));
    assert!(matches!(
        quips.follow(ANA, "me", true).await,
        Err(QuipsError::Invalid(_))
    ));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn editing_the_profile(pool: PgPool) {
    let quips = setup(&pool).await;
    let update = |handle: &str| ProfileUpdate {
        handle: Some(handle.to_string()),
        bio: Some(" hi ".to_string()),
    };
    let ana = quips.update_profile(ANA, update("@Ana_1")).await.unwrap();
    assert_eq!((ana.handle.as_str(), ana.bio.as_str()), ("ana_1", "hi"));
    assert!(matches!(
        quips.update_profile(BEN, update("ana_1")).await,
        Err(QuipsError::HandleTaken)
    ));
    assert!(matches!(
        quips.update_profile(BEN, update("quewd")).await,
        Err(QuipsError::HandleTaken)
    ));
    assert!(matches!(
        quips.update_profile(BEN, update("no spaces")).await,
        Err(QuipsError::Invalid(_))
    ));
}
