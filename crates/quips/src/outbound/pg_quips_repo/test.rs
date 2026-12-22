use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use sqlx::PgPool;
use uuid::Uuid;

use super::PgQuipsRepo;
use crate::domain::{
    models::{
        FeedTab, Media, MediaKind, NewQuip, NotificationKind, ProfileTab, ProfileUpdate,
        QuipsError, StoredFile,
    },
    ports::DirectMessages,
    service::{QuipsService, tags_and_mentions},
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

/// Put two accounts in one team.
async fn together(pool: &PgPool, a: &str, b: &str) {
    // One team per owner: a second call adds to it.
    sqlx::query(
        "INSERT INTO team (id, name, owner_id) VALUES ($1, 't', $2) ON CONFLICT (owner_id) DO NOTHING",
    )
    .bind(Uuid::now_v7())
    .bind(a)
    .execute(pool)
    .await
    .expect("team");
    let team: Uuid = sqlx::query_scalar("SELECT id FROM team WHERE owner_id = $1")
        .bind(a)
        .fetch_one(pool)
        .await
        .expect("team id");
    for user in [a, b] {
        sqlx::query(
            "INSERT INTO team_user (user_id, team_id, team_role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING",
        )
        .bind(user)
        .bind(team)
        .execute(pool)
        .await
        .expect("member");
    }
}

async fn setup(pool: &PgPool) -> QuipsService<PgQuipsRepo> {
    account(pool, ANA, Some(("Ana", "Lee"))).await;
    account(pool, BEN, None).await;
    together(pool, ANA, BEN).await;
    QuipsService::new(PgQuipsRepo::new(pool.clone()))
}

/// The must-not-break: one account, one profile, and nothing the community
/// reads about someone else's quips carries their email address.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn one_profile_per_account_and_no_email_in_the_feed(pool: PgPool) {
    let quips = setup(&pool).await;
    let (a, b, c) = tokio::join!(
        quips.profile(BEN, "me"),
        quips.profile(BEN, "me"),
        quips.lookup(ANA, BEN),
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

    let posted = quips.post_text(BEN, "hello", None).await.unwrap();
    quips
        .post_text(BEN, "and again", Some(posted.id))
        .await
        .unwrap();
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    let thread = quips.thread(ANA, posted.id, None).await.unwrap();
    let theirs = quips
        .profile_quips(ANA, &posted.author.handle, ProfileTab::Quips, None)
        .await
        .unwrap();
    let profile = quips.profile(ANA, "me").await.unwrap();
    let ben = quips
        .profile(ANA, &theirs.quips[0].author.handle)
        .await
        .unwrap();
    for json in [profile, ben.clone()].map(|p| serde_json::to_string(&p).unwrap()) {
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

    // The newer ways to read someone: reposts, quotes, mentions, tags,
    // notifications, search and who-to-follow carry no email address either.
    let ben_handle = ben.handle.clone();
    let tagged = quips
        .post_text(ANA, &format!("hi @{ben_handle} #secretless"), None)
        .await
        .unwrap();
    quips.repost(BEN, tagged.id, true).await.unwrap();
    quips
        .post(
            BEN,
            NewQuip {
                body: "quoting".into(),
                parent_id: None,
                quote_id: Some(tagged.id),
                media: vec![],
            },
            &files(),
        )
        .await
        .unwrap();
    quips.like(BEN, tagged.id, true).await.unwrap();
    quips.follow(BEN, "analee", true).await.unwrap();
    let mut reads = vec![];
    for viewer in [ANA, BEN] {
        reads.push(
            serde_json::to_string(&quips.feed(viewer, FeedTab::Latest, None).await.unwrap())
                .unwrap(),
        );
        reads.push(
            serde_json::to_string(&quips.tag(viewer, "secretless", None).await.unwrap()).unwrap(),
        );
        reads
            .push(serde_json::to_string(&quips.search(viewer, "an", None).await.unwrap()).unwrap());
        reads
            .push(serde_json::to_string(&quips.search(viewer, "hi", None).await.unwrap()).unwrap());
        reads.push(serde_json::to_string(&quips.discover(viewer).await.unwrap()).unwrap());
        reads.push(
            serde_json::to_string(&quips.notifications(viewer, None).await.unwrap()).unwrap(),
        );
        reads.push(
            serde_json::to_string(&quips.thread(viewer, tagged.id, None).await.unwrap()).unwrap(),
        );
    }
    let kinds: Vec<_> = quips
        .notifications(ANA, None)
        .await
        .unwrap()
        .notifications
        .iter()
        .map(|n| n.kind)
        .collect();
    assert!(
        kinds.contains(&NotificationKind::Like)
            && kinds.contains(&NotificationKind::Repost)
            && kinds.contains(&NotificationKind::Quote),
        "{kinds:?}"
    );
    for json in reads {
        assert!(!json.contains("secret@"), "email leaked: {json}");
        assert!(!json.contains("example.com"), "email leaked: {json}");
        assert!(!json.contains("macro|"), "account id leaked: {json}");
    }
    let one: i64 = sqlx::query_scalar("SELECT count(*) FROM quip_profile")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(one, 2, "one profile per account, however it is reached");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn profiles_are_named_from_the_account(pool: PgPool) {
    let quips = setup(&pool).await;
    let ana = quips.profile(ANA, "me").await.unwrap();
    assert_eq!(
        (ana.handle.as_str(), ana.name.as_str()),
        ("analee", "Ana Lee")
    );
    assert!(ana.is_me);
    let ben = quips.lookup(ANA, BEN).await.unwrap();
    assert!(ben.handle.starts_with("member_"), "{}", ben.handle);
    // An account with no name shows as a Quewd member, never its handle or
    // email (site audit 12-18: authors read "member_5c088e").
    assert_eq!(ben.name, "Quewd member");
    assert!(!ben.is_me);
    assert!(matches!(
        quips.lookup(ANA, "macro|nobody@example.com").await,
        Err(QuipsError::NotFound)
    ));

    // A second Ana Lee gets a handle of her own.
    account(&pool, "macro|ana2@example.com", Some(("Ana", "Lee"))).await;
    let other = quips.profile("macro|ana2@example.com", "me").await.unwrap();
    assert!(other.handle.starts_with("analee_"), "{}", other.handle);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn post_reply_like_delete(pool: PgPool) {
    let quips = setup(&pool).await;
    let first = quips
        .post_text(ANA, "  first\u{202E}  ", None)
        .await
        .unwrap();
    assert_eq!(first.body, "first");
    assert!(matches!(
        quips.post_text(ANA, "   ", None).await,
        Err(QuipsError::Invalid(_))
    ));
    assert!(matches!(
        quips.post_text(ANA, &"é".repeat(281), None).await,
        Err(QuipsError::Invalid(_))
    ));
    quips.post_text(ANA, &"é".repeat(280), None).await.unwrap();

    let reply = quips
        .post_text(BEN, "a reply", Some(first.id))
        .await
        .unwrap();
    quips.like(BEN, first.id, true).await.unwrap();
    let liked = quips.like(BEN, first.id, true).await.unwrap();
    assert_eq!(
        (liked.like_count, liked.reply_count, liked.liked_by_me),
        (1, 1, true)
    );

    let thread = quips.thread(ANA, first.id, None).await.unwrap();
    assert_eq!(thread.replies.len(), 1);
    assert!(!thread.quip.liked_by_me && thread.quip.is_mine);
    let up = quips.thread(ANA, reply.id, None).await.unwrap();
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
        quips.thread(ANA, first.id, None).await,
        Err(QuipsError::NotFound)
    ));
    assert!(matches!(
        quips.like(BEN, first.id, true).await,
        Err(QuipsError::NotFound)
    ));
    assert!(matches!(
        quips.post_text(BEN, "late", Some(first.id)).await,
        Err(QuipsError::NotFound)
    ));
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn following_and_pages(pool: PgPool) {
    let quips = setup(&pool).await;
    for n in 0..31 {
        quips
            .post_text(BEN, &format!("ben {n}"), None)
            .await
            .unwrap();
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

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn editing_the_profile(pool: PgPool) {
    let quips = setup(&pool).await;
    let update = |handle: &str| ProfileUpdate {
        handle: Some(handle.to_string()),
        bio: Some(" hi ".to_string()),
        ..ProfileUpdate::default()
    };
    let ana = quips
        .update_profile(ANA, update("@Ana_1"), &files())
        .await
        .unwrap();
    assert_eq!((ana.handle.as_str(), ana.bio.as_str()), ("ana_1", "hi"));
    assert!(matches!(
        quips.update_profile(BEN, update("ana_1"), &files()).await,
        Err(QuipsError::HandleTaken)
    ));
    assert!(matches!(
        quips.update_profile(BEN, update("quewd"), &files()).await,
        Err(QuipsError::HandleTaken)
    ));
    assert!(matches!(
        quips
            .update_profile(BEN, update("no spaces"), &files())
            .await,
        Err(QuipsError::Invalid(_))
    ));
}

/// An account id from a stranger answers nothing and makes nothing.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn strangers_cannot_be_looked_up(pool: PgPool) {
    let quips = setup(&pool).await;
    const CY: &str = "macro|cy@example.com";
    account(&pool, CY, Some(("Cy", "Ng"))).await;
    assert!(matches!(
        quips.lookup(ANA, CY).await,
        Err(QuipsError::NotFound)
    ));
    // Nor through the handle route, which never takes an account id.
    assert!(matches!(
        quips.profile(ANA, CY).await,
        Err(QuipsError::NotFound)
    ));
    let made: i64 = sqlx::query_scalar("SELECT count(*) FROM quip_profile WHERE user_id = $1")
        .bind(CY)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(made, 0);
    together(&pool, ANA, CY).await;
    assert_eq!(quips.lookup(ANA, CY).await.unwrap().name, "Cy Ng");
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn replies_page_and_blank_quips_are_refused(pool: PgPool) {
    let quips = setup(&pool).await;
    for blank in ["  ", "\u{200B}\u{200D}", "\u{2800}\u{3164}"] {
        assert!(matches!(
            quips.post_text(ANA, blank, None).await,
            Err(QuipsError::Invalid(_))
        ));
    }
    let root = quips.post_text(ANA, "root", None).await.unwrap();
    for n in 0..31 {
        quips
            .post_text(BEN, &format!("reply {n}"), Some(root.id))
            .await
            .unwrap();
    }
    let first = quips.thread(ANA, root.id, None).await.unwrap();
    assert_eq!(first.replies.len(), 30);
    let rest = quips.thread(ANA, root.id, first.next_cursor).await.unwrap();
    assert_eq!(rest.replies.len(), 1);
    assert_eq!(rest.replies[0].body, "reply 30");
    assert!(rest.next_cursor.is_none());
}

/// The file store: ANA owns the files these tests use, BEN owns one.
struct Files(std::collections::HashMap<&'static str, StoredFile>);

fn stored(owner: &str, content_type: &str, uploaded: bool) -> StoredFile {
    StoredFile {
        owner_id: owner.into(),
        content_type: content_type.into(),
        uploaded,
    }
}

fn files() -> Files {
    let mut all = std::collections::HashMap::new();
    for id in [
        "file-id-0",
        "file-id-1",
        "file-id-2",
        "file-id-3",
        "file-id-4",
        "avatar-file-1",
    ] {
        all.insert(id, stored(ANA, "image/png", true));
    }
    all.insert("video-file-1", stored(ANA, "video/mp4", true));
    all.insert("ben-file-1", stored(BEN, "image/png", true));
    Files(all)
}

impl DirectMessages for Files {
    async fn file(&self, id: &str) -> Result<Option<StoredFile>, QuipsError> {
        Ok(self.0.get(id).cloned())
    }
    async fn open(&self, _from: &str, _to: &str) -> Result<String, QuipsError> {
        Ok("channel".into())
    }
}

/// Records who was to be connected.
#[derive(Default)]
struct Opened(std::sync::Mutex<Vec<(String, String)>>);

impl DirectMessages for Opened {
    async fn file(&self, _id: &str) -> Result<Option<StoredFile>, QuipsError> {
        Ok(None)
    }
    async fn open(&self, from: &str, to: &str) -> Result<String, QuipsError> {
        self.0.lock().unwrap().push((from.into(), to.into()));
        Ok("channel".into())
    }
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_message_goes_to_the_account_behind_the_handle(pool: PgPool) {
    let quips = setup(&pool).await;
    let ben = quips.profile(BEN, "me").await.unwrap().handle;
    let opened = Opened::default();
    assert_eq!(quips.message(ANA, &ben, &opened).await.unwrap(), "channel");
    for who in ["me", "nobody_here", BEN] {
        assert!(quips.message(ANA, who, &opened).await.is_err());
    }
    assert_eq!(*opened.0.lock().unwrap(), [(ANA.into(), BEN.into())]);
}

fn media(kind: MediaKind, id: &str) -> Media {
    Media {
        kind,
        file_id: id.to_string(),
    }
}

#[test]
fn tags_and_mentions_are_read_from_words() {
    let (tags, mentions) =
        tags_and_mentions("Hi @Ana_Lee and @bo, mail x@bar #Rust #rust #2024 #ok_1 x#no");
    assert_eq!(tags, ["rust", "ok_1"]);
    assert_eq!(mentions, ["ana_lee"]);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn pictures_and_video_ride_on_a_quip(pool: PgPool) {
    let quips = setup(&pool).await;
    let new = |media: Vec<Media>| NewQuip {
        body: "look".into(),
        media,
        ..NewQuip::default()
    };
    let images: Vec<Media> = (0..4)
        .map(|n| media(MediaKind::Image, &format!("file-id-{n}")))
        .collect();
    let q = quips.post(ANA, new(images), &files()).await.unwrap();
    assert_eq!(q.media.len(), 4);
    assert_eq!(q.media[2].file_id, "file-id-2");
    // Picture-only is allowed; five pictures, video plus picture, and bad ids are not.
    let only = quips
        .post(
            ANA,
            NewQuip {
                media: vec![media(MediaKind::Video, "video-file-1")],
                ..NewQuip::default()
            },
            &files(),
        )
        .await
        .unwrap();
    assert_eq!(only.media[0].kind, MediaKind::Video);
    let five: Vec<Media> = (0..5)
        .map(|n| media(MediaKind::Image, &format!("file-id-{n}")))
        .collect();
    for bad in [
        five,
        vec![
            media(MediaKind::Video, "video-file-1"),
            media(MediaKind::Image, "file-id-1"),
        ],
        vec![media(MediaKind::Image, "../etc/passwd")],
    ] {
        assert!(matches!(
            quips.post(ANA, new(bad), &files()).await,
            Err(QuipsError::Invalid(_))
        ));
    }
    let on_profile = quips
        .profile_quips(BEN, &q.author.handle, ProfileTab::Media, None)
        .await
        .unwrap();
    assert_eq!(on_profile.quips.len(), 2);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn reposts_and_quotes(pool: PgPool) {
    let quips = setup(&pool).await;
    let first = quips.post_text(ANA, "original", None).await.unwrap();
    let reposted = quips.repost(BEN, first.id, true).await.unwrap();
    assert_eq!((reposted.repost_count, reposted.reposted_by_me), (1, true));
    quips.repost(BEN, first.id, true).await.unwrap();
    // The repost is a feed entry of its own, marked with who made it.
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert_eq!(feed.quips.len(), 2);
    assert!(feed.quips[0].reposted_by.is_some() && feed.quips[1].reposted_by.is_none());
    assert_ne!(feed.quips[0].cursor, feed.quips[0].id);
    let ben = quips.profile(BEN, "me").await.unwrap();
    let theirs = quips
        .profile_quips(ANA, &ben.handle, ProfileTab::Quips, None)
        .await
        .unwrap();
    assert_eq!(theirs.quips.len(), 1);
    assert_eq!(
        quips
            .repost(BEN, first.id, false)
            .await
            .unwrap()
            .repost_count,
        0
    );

    let reply = quips.post_text(BEN, "reply", Some(first.id)).await.unwrap();
    assert!(matches!(
        quips.repost(ANA, reply.id, true).await,
        Err(QuipsError::Invalid(_))
    ));

    let quote = quips
        .post(
            BEN,
            NewQuip {
                body: "so true".into(),
                quote_id: Some(first.id),
                ..NewQuip::default()
            },
            &files(),
        )
        .await
        .unwrap();
    assert_eq!(
        quote.quote.as_ref().map(|q| q.body.as_str()),
        Some("original")
    );
    assert_eq!(
        quips
            .thread(ANA, first.id, None)
            .await
            .unwrap()
            .quip
            .repost_count,
        1
    );
    quips.delete(ANA, first.id).await.unwrap();
    let after = quips.thread(BEN, quote.id, None).await.unwrap();
    assert!(after.quip.quote.is_none());
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn mentions_tags_search_and_notifications(pool: PgPool) {
    let quips = setup(&pool).await;
    let ana = quips.profile(ANA, "me").await.unwrap();
    let ben = quips.profile(BEN, "me").await.unwrap();
    let quip = quips
        .post_text(
            BEN,
            &format!("hello @{} about #Quips and #launch", ana.handle),
            None,
        )
        .await
        .unwrap();
    // Mentioning yourself or a stranger's handle tells nobody.
    quips
        .post_text(BEN, &format!("note to @{} #quips", ben.handle), None)
        .await
        .unwrap();
    quips.post_text(BEN, "@nobody_here hi", None).await.unwrap();

    let told = quips.notifications(ANA, None).await.unwrap();
    assert_eq!(told.unread, 1);
    assert_eq!(told.notifications[0].kind, NotificationKind::Mention);
    assert_eq!(told.notifications[0].quip.as_ref().unwrap().id, quip.id);
    assert_eq!(
        quips
            .notifications(BEN, None)
            .await
            .unwrap()
            .notifications
            .len(),
        0
    );

    // Replying, liking, reposting and following tell the other person once.
    let own = quips.post_text(ANA, "mine", None).await.unwrap();
    quips.post_text(BEN, "reply", Some(own.id)).await.unwrap();
    for _ in 0..2 {
        quips.like(BEN, own.id, true).await.unwrap();
        quips.repost(BEN, own.id, true).await.unwrap();
        quips.follow(BEN, &ana.handle, true).await.unwrap();
    }
    let all = quips.notifications(ANA, None).await.unwrap();
    let count = |kind| all.notifications.iter().filter(|n| n.kind == kind).count();
    assert_eq!(count(NotificationKind::Like), 1);
    assert_eq!(count(NotificationKind::Repost), 1);
    assert_eq!(count(NotificationKind::Follow), 1);
    assert_eq!(count(NotificationKind::Reply), 1);
    assert_eq!(all.unread, 5);
    quips.mark_read(ANA).await.unwrap();
    assert_eq!(quips.unread(ANA).await.unwrap(), 0);
    // Liking your own quip tells nobody.
    quips.like(ANA, own.id, true).await.unwrap();
    assert_eq!(quips.unread(ANA).await.unwrap(), 0);

    let tagged = quips.tag(ANA, "#Quips", None).await.unwrap();
    assert_eq!(tagged.quips.len(), 2);
    let found = quips.search(ANA, "ABOUT", None).await.unwrap();
    assert_eq!(found.quips.quips.len(), 1);
    assert!(
        quips
            .search(ANA, "100%", None)
            .await
            .unwrap()
            .quips
            .quips
            .is_empty()
    );
    let people = quips
        .search(ANA, &ben.handle[..4], None)
        .await
        .unwrap()
        .people;
    assert_eq!(people.len(), 1);
    assert!(
        !serde_json::to_string(&people)
            .unwrap()
            .contains("example.com")
    );

    let side = quips.discover(ANA).await.unwrap();
    assert_eq!(side.trending[0].tag, "quips");
    assert_eq!(side.trending[0].count, 2);
    // Ana follows nobody yet and Ben follows Ana: Ben is the one to suggest.
    assert_eq!(side.who_to_follow.len(), 1);
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn mute_block_and_report(pool: PgPool) {
    let quips = setup(&pool).await;
    let ana = quips.profile(ANA, "me").await.unwrap();
    let ben = quips.profile(BEN, "me").await.unwrap();
    let theirs = quips.post_text(BEN, "ben says", None).await.unwrap();
    quips.post_text(ANA, "ana says", None).await.unwrap();

    quips.mute(ANA, &ben.handle, true).await.unwrap();
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert_eq!(feed.quips.len(), 1);
    // A muted person is still on their own profile and in a direct link.
    assert_eq!(
        quips
            .profile_quips(ANA, &ben.handle, ProfileTab::Quips, None)
            .await
            .unwrap()
            .quips
            .len(),
        1
    );
    quips.thread(ANA, theirs.id, None).await.unwrap();
    quips.mute(ANA, &ben.handle, false).await.unwrap();

    let notice = quips.report(ANA, theirs.id, " spam ").await.unwrap();
    assert_eq!(notice.quip_id, theirs.id);
    assert_eq!(notice.reason, "spam");
    assert_eq!(notice.reporter_user_id, ANA);
    quips.report(ANA, theirs.id, "again").await.unwrap();
    let reports: i64 = sqlx::query_scalar("SELECT count(*) FROM quip_report")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(reports, 1);
    assert!(quips.report(BEN, theirs.id, "").await.is_err());

    quips.follow(BEN, &ana.handle, true).await.unwrap();
    let blocked = quips.block(ANA, &ben.handle, true).await.unwrap();
    assert!(blocked.blocked_by_me && !blocked.followed_by_me);
    // Neither sees the other: feed, thread, profile, follow, reply, message.
    assert_eq!(
        quips
            .feed(BEN, FeedTab::Latest, None)
            .await
            .unwrap()
            .quips
            .len(),
        1
    );
    assert_eq!(
        quips
            .feed(ANA, FeedTab::Latest, None)
            .await
            .unwrap()
            .quips
            .len(),
        1
    );
    assert!(matches!(
        quips.thread(ANA, theirs.id, None).await,
        Err(QuipsError::NotFound)
    ));
    assert!(matches!(
        quips.profile(BEN, &ana.handle).await,
        Err(QuipsError::NotFound)
    ));
    assert!(matches!(
        quips.follow(BEN, &ana.handle, true).await,
        Err(QuipsError::NotFound) // someone who blocked you looks like no one
    ));
    assert!(matches!(
        quips.follow(ANA, &ben.handle, true).await,
        Err(QuipsError::Forbidden)
    ));
    let mine = quips.feed(ANA, FeedTab::Latest, None).await.unwrap().quips[0].id;
    assert!(matches!(
        quips.post_text(BEN, "hi", Some(mine)).await,
        Err(QuipsError::NotFound)
    ));
    assert!(matches!(
        quips.message(ANA, &ben.handle, &Opened::default()).await,
        Err(QuipsError::Forbidden)
    ));
    quips.block(ANA, &ben.handle, false).await.unwrap();
    assert_eq!(
        quips
            .feed(ANA, FeedTab::Latest, None)
            .await
            .unwrap()
            .quips
            .len(),
        2
    );
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn own_name_picture_and_the_pinned_official_post(pool: PgPool) {
    let quips = setup(&pool).await;
    let profile = quips
        .update_profile(
            ANA,
            ProfileUpdate {
                display_name: Some("  Ana, who writes ".into()),
                avatar_file_id: Some("avatar-file-1".into()),
                ..ProfileUpdate::default()
            },
            &files(),
        )
        .await
        .unwrap();
    assert_eq!(profile.name, "Ana, who writes");
    assert_eq!(profile.avatar_file_id.as_deref(), Some("avatar-file-1"));
    assert!(matches!(
        quips
            .update_profile(
                ANA,
                ProfileUpdate {
                    avatar_file_id: Some("a/b".into()),
                    ..ProfileUpdate::default()
                },
                &files()
            )
            .await,
        Err(QuipsError::Invalid(_))
    ));
    // Clearing goes back to the account's own name, and the other field stays.
    let cleared = quips
        .update_profile(
            ANA,
            ProfileUpdate {
                display_name: Some(String::new()),
                ..ProfileUpdate::default()
            },
            &files(),
        )
        .await
        .unwrap();
    assert_eq!(
        (cleared.name.as_str(), cleared.avatar_file_id.is_some()),
        ("Ana Lee", true)
    );

    let welcome = quips
        .post_text(BEN, "Welcome to Quips", None)
        .await
        .unwrap();
    let handle = welcome.author.handle.clone();
    sqlx::query("INSERT INTO quip_profile_ext (profile_id, official) VALUES ($1, true)")
        .bind(welcome.author.profile_id)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO quip_pinned (quip_id) VALUES ($1)")
        .bind(welcome.id)
        .execute(&pool)
        .await
        .unwrap();
    for n in 0..3 {
        quips
            .post_text(ANA, &format!("later {n}"), None)
            .await
            .unwrap();
    }
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert_eq!(feed.quips[0].id, welcome.id);
    assert!(feed.quips[0].pinned && feed.quips[0].author.official);
    assert_eq!(feed.quips.iter().filter(|q| q.id == welcome.id).count(), 1);
    assert!(quips.profile(ANA, &handle).await.unwrap().official);
    // Official accounts lead the people to follow.
    assert_eq!(
        quips.discover(ANA).await.unwrap().who_to_follow[0]
            .author
            .handle,
        handle
    );
}

/// A name that is really an email address is never shown, nor made into the
/// handle: the account is a Quewd member (site audit 12-18).
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_email_stored_as_a_name_is_not_shown(pool: PgPool) {
    account(
        &pool,
        "macro|odd@example.com",
        Some(("odd@example.com", "")),
    )
    .await;
    account(&pool, ANA, None).await;
    let quips = QuipsService::new(PgQuipsRepo::new(pool.clone()));
    quips.profile(ANA, "me").await.unwrap();
    let odd = quips.profile("macro|odd@example.com", "me").await.unwrap();
    assert_eq!(odd.name, "Quewd member");
    assert!(odd.handle.starts_with("member_"), "{}", odd.handle);
    let json = serde_json::to_string(&odd).unwrap();
    assert!(!json.contains('@'), "email shown as a name: {json}");
    assert!(!json.contains("odd"), "email shown as a handle: {json}");
}

/// A name kept only on the account row (not in the user info) is the
/// member's name, so a named member never reads "Quewd member".
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn an_account_row_name_is_shown(pool: PgPool) {
    account(&pool, BEN, None).await;
    account(&pool, ANA, None).await;
    sqlx::query(r#"UPDATE "User" SET "firstName" = 'Ben', "lastName" = 'Ortiz' WHERE id = $1"#)
        .bind(BEN)
        .execute(&pool)
        .await
        .expect("name");
    let quips = QuipsService::new(PgQuipsRepo::new(pool.clone()));
    quips.profile(ANA, "me").await.unwrap();
    let ben = quips.profile(BEN, "me").await.unwrap();
    assert_eq!(ben.name, "Ben Ortiz");
    sqlx::query(r#"UPDATE "User" SET "firstName" = NULL, "lastName" = NULL, name = 'Ben O.' WHERE id = $1"#)
        .bind(BEN)
        .execute(&pool)
        .await
        .expect("name");
    let ben = quips.profile(BEN, "me").await.unwrap();
    assert_eq!(ben.name, "Ben O.");
}

/// Files must exist, be finished, belong to the caller and be the right sort.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn files_must_be_yours_finished_and_the_right_type(pool: PgPool) {
    let quips = setup(&pool).await;
    let post = |who: &'static str, item: Media| {
        let quips = &quips;
        async move {
            quips
                .post(
                    who,
                    NewQuip {
                        body: "x".into(),
                        media: vec![item],
                        ..NewQuip::default()
                    },
                    &files(),
                )
                .await
        }
    };
    for (who, item) in [
        (ANA, media(MediaKind::Image, "ben-file-1")),
        (ANA, media(MediaKind::Image, "nothing-here-1")),
        (ANA, media(MediaKind::Video, "file-id-0")),
        (ANA, media(MediaKind::Image, "video-file-1")),
    ] {
        assert!(
            matches!(post(who, item).await, Err(QuipsError::Invalid(_))),
            "{who} should be refused"
        );
    }
    post(BEN, media(MediaKind::Image, "ben-file-1"))
        .await
        .unwrap();
    let avatar = |id: &str| ProfileUpdate {
        avatar_file_id: Some(id.into()),
        ..ProfileUpdate::default()
    };
    for id in [
        "ben-file-1",
        "video-file-1",
        "nothing-here-1",
    ] {
        assert!(
            matches!(
                quips.update_profile(ANA, avatar(id), &files()).await,
                Err(QuipsError::Invalid(_))
            ),
            "{id} as a picture"
        );
    }
    quips
        .update_profile(ANA, avatar("avatar-file-1"), &files())
        .await
        .unwrap();
    // Clearing the picture needs no file.
    quips
        .update_profile(ANA, avatar(""), &files())
        .await
        .unwrap();
}

/// Posting, following and reporting are limited per minute; a quip notifies at most ten.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn actions_are_rate_limited(pool: PgPool) {
    let quips = setup(&pool).await;
    let ben = quips.profile(BEN, "me").await.unwrap();
    let text = |body: String| NewQuip {
        body,
        ..NewQuip::default()
    };
    for n in 0..10 {
        quips
            .post(ANA, text(format!("n{n}")), &files())
            .await
            .unwrap();
    }
    assert!(matches!(
        quips.post(ANA, text("one more".into()), &files()).await,
        Err(QuipsError::TooMany)
    ));
    // Someone else is not slowed down by it.
    quips
        .post(BEN, text("fine".into()), &files())
        .await
        .unwrap();

    // Reports: ten, then slow down.
    let mut ids = vec![];
    for n in 0..11 {
        ids.push(
            quips
                .post_text(BEN, &format!("r{n}"), None)
                .await
                .unwrap()
                .id,
        );
    }
    for id in &ids[..10] {
        quips.report(ANA, *id, "spam").await.unwrap();
    }
    assert!(matches!(
        quips.report(ANA, ids[10], "spam").await,
        Err(QuipsError::TooMany)
    ));
    // Follows: thirty a minute.
    sqlx::query("DELETE FROM quip_follow")
        .execute(&pool)
        .await
        .unwrap();
    let ana = quips.profile(ANA, "me").await.unwrap();
    for n in 0..30 {
        let who = format!("macro|f{n}@example.com");
        account(&pool, &who, None).await;
        together(&pool, ANA, &who).await;
        let handle = quips.profile(&who, "me").await.unwrap().handle;
        quips.follow(ANA, &handle, true).await.unwrap();
    }
    assert!(matches!(
        quips.follow(ANA, &ben.handle, true).await,
        Err(QuipsError::TooMany)
    ));
    let _ = ana;
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_quip_mentions_at_most_ten_people(pool: PgPool) {
    let quips = setup(&pool).await;
    let mut tags = String::new();
    for n in 0..12 {
        let who = format!("macro|m{n}@example.com");
        account(&pool, &who, None).await;
        together(&pool, ANA, &who).await;
        let handle = quips.profile(&who, "me").await.unwrap().handle;
        tags.push_str(&format!("@{handle} "));
    }
    quips.post_text(ANA, &tags, None).await.unwrap();
    let notified: i64 =
        sqlx::query_scalar("SELECT count(*) FROM quip_notification WHERE kind = 'mention'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(notified, 10);
}

/// Only the official account reads reports; names like "Quewd" are kept for it.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn reports_are_read_by_the_official_account_only(pool: PgPool) {
    let quips = setup(&pool).await;
    let ben = quips.profile(BEN, "me").await.unwrap();
    let theirs = quips.post_text(BEN, "rude", None).await.unwrap();
    quips.report(ANA, theirs.id, "harassment").await.unwrap();
    assert!(matches!(
        quips.reports(ANA).await,
        Err(QuipsError::NotFound)
    ));
    sqlx::query("INSERT INTO quip_profile_ext (profile_id, official) VALUES ($1, true)")
        .bind(ben.id)
        .execute(&pool)
        .await
        .unwrap();
    let seen = quips.reports(BEN).await.unwrap();
    assert_eq!(seen.len(), 1);
    assert_eq!(
        (seen[0].reason.as_str(), seen[0].body.as_str()),
        ("harassment", "rude")
    );
    let json = serde_json::to_string(&seen).unwrap();
    assert!(!json.contains("example.com"), "email leaked: {json}");

    let name = |n: &str| ProfileUpdate {
        display_name: Some(n.into()),
        ..ProfileUpdate::default()
    };
    quips
        .update_profile(ANA, name(" Quewd Support "), &files())
        .await
        .unwrap();
    assert!(matches!(
        quips.update_profile(ANA, name("QUEWD"), &files()).await,
        Err(QuipsError::Invalid(_))
    ));
    quips
        .update_profile(BEN, name("Quewd"), &files())
        .await
        .unwrap();
}

/// A muted person's notifications are hidden; the pinned post shows once and not from a block.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn mute_hides_notifications_and_the_pinned_post_shows_once(pool: PgPool) {
    let quips = setup(&pool).await;
    let ana = quips.profile(ANA, "me").await.unwrap();
    let ben = quips.profile(BEN, "me").await.unwrap();
    quips.follow(BEN, &ana.handle, true).await.unwrap();
    assert_eq!(
        quips
            .notifications(ANA, None)
            .await
            .unwrap()
            .notifications
            .len(),
        1
    );
    quips.mute(ANA, &ben.handle, true).await.unwrap();
    let page = quips.notifications(ANA, None).await.unwrap();
    assert_eq!((page.notifications.len(), page.unread), (0, 0));
    quips.mute(ANA, &ben.handle, false).await.unwrap();

    // The pinned post comes first on page one, and only once over every page.
    let welcome = quips.post_text(BEN, "Welcome", None).await.unwrap();
    sqlx::query("INSERT INTO quip_pinned (quip_id) VALUES ($1)")
        .bind(welcome.id)
        .execute(&pool)
        .await
        .unwrap();
    for n in 0..35 {
        quips
            .post_text(BEN, &format!("later {n}"), None)
            .await
            .unwrap();
    }
    let first = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert_eq!(first.quips[0].id, welcome.id);
    let second = quips
        .feed(ANA, FeedTab::Latest, first.next_cursor)
        .await
        .unwrap();
    let all = first.quips.iter().chain(second.quips.iter());
    assert_eq!(all.filter(|q| q.id == welcome.id).count(), 1);
    // Blocking the official account removes its pinned post too.
    quips.block(ANA, &ben.handle, true).await.unwrap();
    assert!(
        quips
            .feed(ANA, FeedTab::Latest, None)
            .await
            .unwrap()
            .quips
            .iter()
            .all(|q| q.id != welcome.id)
    );
}

/// A display name or bio that looks like an email address is refused.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_name_or_bio_with_an_at_sign_is_refused(pool: PgPool) {
    let quips = setup(&pool).await;
    for update in [
        ProfileUpdate {
            display_name: Some("ana@example.com".into()),
            ..ProfileUpdate::default()
        },
        ProfileUpdate {
            bio: Some("write to me at ana@example.com".into()),
            ..ProfileUpdate::default()
        },
    ] {
        assert!(matches!(
            quips.update_profile(ANA, update, &files()).await,
            Err(QuipsError::Invalid(_))
        ));
    }
    let ok = ProfileUpdate {
        display_name: Some("Ana".into()),
        bio: Some("hello".into()),
        ..ProfileUpdate::default()
    };
    quips.update_profile(ANA, ok, &files()).await.unwrap();
}

// ---- Source feeds -------------------------------------------------------

use crate::domain::{
    service::SOURCE_SHARE,
    sources::{
        DueSource, FetchError, FetchedPost, Presence, SourceClient, SourceFeeder, SourceStore,
        StoredPost,
    },
};
use crate::outbound::pg_source_store::PgSourceStore;

/// A source feed's profile, with no account behind it.
async fn source(pool: &PgPool, slug: &str, name: &str, platform: &str, topic: &str) -> Uuid {
    let id = Uuid::now_v7();
    sqlx::query("INSERT INTO quip_profile (id, user_id, handle, kind) VALUES ($1, NULL, $2, 'source')")
        .bind(id)
        .bind(format!("feed_{slug}"))
        .execute(pool)
        .await
        .expect("source profile");
    sqlx::query(
        "INSERT INTO quip_source (profile_id, person_name, platform, topic, home_url, feed_ref)
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(id)
    .bind(name)
    .bind(platform)
    .bind(topic)
    .bind(format!("https://example.com/{slug}"))
    .bind(format!("ref-{slug}"))
    .execute(pool)
    .await
    .expect("source");
    id
}

fn fetched(id: &str, minutes_ago: i64) -> FetchedPost {
    FetchedPost {
        external_id: id.to_string(),
        url: format!("https://example.com/post/{id}"),
        text: None,
        title: Some(format!("Video {id}")),
        preview_image_url: None,
        published_at: chrono::Utc::now() - chrono::Duration::minutes(minutes_ago),
        likes: Some(1000),
        replies: None,
        views: Some(50_000),
    }
}

async fn add_post(pool: &PgPool, source: Uuid, id: &str, minutes_ago: i64) -> bool {
    let post = fetched(id, minutes_ago);
    let quip = crate::domain::sources::quip_id_at(post.published_at, chrono::Utc::now());
    PgSourceStore::new(pool.clone())
        .insert_post(source, quip, &crate::domain::sources::body_for(&post), &post)
        .await
        .unwrap()
}

fn on(pool: &PgPool) -> QuipsService<PgQuipsRepo> {
    QuipsService::with_source_feeds(PgQuipsRepo::new(pool.clone()), true)
}

/// Must-not-break: a feed never shows without its label, nobody can message
/// it, people's quips lead the page, and feeds fill at most a third of it.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn source_feeds_are_labelled_unmessageable_and_capped(pool: PgPool) {
    setup(&pool).await;
    let quips = on(&pool);
    let casey = source(&pool, "caseyneistat", "Casey Neistat", "youtube", "creators").await;
    for i in 0..15 {
        assert!(add_post(&pool, casey, &format!("v{i}"), i).await);
    }
    quips.post_text(BEN, "a person first", None).await.unwrap();

    let page = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert_eq!(page.quips[0].body, "a person first");
    let from_feeds: Vec<_> = page.quips.iter().filter(|q| q.author.source.is_some()).collect();
    assert_eq!(from_feeds.len() as i64, SOURCE_SHARE);
    assert!(page.next_source_cursor.is_some());
    for quip in &from_feeds {
        let label = quip.author.source.as_ref().unwrap();
        assert_eq!(label.label, "From YouTube · not run by Casey Neistat");
        assert_eq!(quip.author.name, "Casey Neistat · YouTube feed");
        assert!(quip.author.handle.starts_with("feed_"));
        assert!(!quip.author.official);
        let origin = quip.origin.as_ref().expect("link to the original");
        assert!(origin.url.starts_with("https://example.com/post/"));
        assert_eq!(origin.views, Some(50_000));
        assert_eq!(quip.like_count, 0, "Quewd likes start at zero, apart from the site's");
    }
    // Every source quip in the JSON carries its label.
    let json = serde_json::to_value(&page).unwrap();
    for quip in json["quips"].as_array().unwrap() {
        if quip["author"]["handle"].as_str().unwrap().starts_with("feed_") {
            assert!(quip["author"]["source"]["label"].is_string());
            assert!(quip["origin"]["url"].is_string());
        }
    }

    // The next page carries the rest, and nothing twice.
    let next = quips
        .feed_at(
            ANA,
            FeedTab::Latest,
            crate::domain::service::FeedPosition {
                before: page.next_cursor,
                source_before: page.next_source_cursor,
                people_done: page.next_cursor.is_none(),
            },
        )
        .await
        .unwrap();
    assert_eq!(next.quips.len(), 5);
    let first: Vec<Uuid> = page.quips.iter().map(|q| q.id).collect();
    assert!(next.quips.iter().all(|q| !first.contains(&q.id)));

    // Nobody can message a feed, and its profile says what it is.
    let profile = quips.profile(ANA, "feed_caseyneistat").await.unwrap();
    assert!(profile.source.is_some());
    assert!(profile.user_id.is_none());
    assert!(matches!(
        quips.message(ANA, "feed_caseyneistat", &Opened::default()).await,
        Err(QuipsError::Invalid(_))
    ));
    // Comments are Quewd people's own; the feed is never told or made to answer.
    let reply = quips
        .post_text(ANA, "nice video", Some(from_feeds[0].id))
        .await
        .unwrap();
    assert!(reply.author.source.is_none());
    let told: i64 = sqlx::query_scalar("SELECT count(*) FROM quip_notification WHERE recipient_id = $1")
        .bind(casey)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(told, 0);
    // People's feed handles and the account rule hold in the database too.
    assert!(matches!(
        quips
            .update_profile(
                BEN,
                ProfileUpdate {
                    handle: Some("feed_ben".into()),
                    ..ProfileUpdate::default()
                },
                &Opened::default(),
            )
            .await,
        Err(QuipsError::HandleTaken)
    ));
    let with_account = sqlx::query(
        "INSERT INTO quip_profile (id, user_id, handle, kind) VALUES ($1, $2, 'feed_fake', 'source')",
    )
    .bind(Uuid::now_v7())
    .bind(ANA)
    .execute(&pool)
    .await;
    assert!(with_account.is_err(), "a source feed can never have an account");
}

/// Must-not-break: unfollow, block and the Feeds list hold, and starter
/// follows are given once only.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn unfollow_block_and_topics_hold(pool: PgPool) {
    setup(&pool).await;
    let quips = on(&pool);
    let casey = source(&pool, "caseyneistat", "Casey Neistat", "youtube", "creators").await;
    let news = source(&pool, "apnews", "Associated Press", "youtube", "news").await;
    let politics = source(&pool, "whitehouse", "The White House", "youtube", "politics").await;
    for (s, id) in [(casey, "c1"), (news, "n1"), (politics, "p1")] {
        add_post(&pool, s, id, 5).await;
    }
    let authors = |page: &crate::domain::models::QuipPage| -> Vec<String> {
        page.quips.iter().map(|q| q.author.handle.clone()).collect()
    };

    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert!(authors(&feed).contains(&"feed_caseyneistat".to_string()));
    assert!(authors(&feed).contains(&"feed_apnews".to_string()));
    assert!(
        !authors(&feed).contains(&"feed_whitehouse".to_string()),
        "politics is off by default"
    );

    quips.follow(ANA, "feed_caseyneistat", false).await.unwrap();
    for _ in 0..2 {
        let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
        assert!(!authors(&feed).contains(&"feed_caseyneistat".to_string()));
    }

    quips.block(ANA, "feed_apnews", true).await.unwrap();
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert!(!authors(&feed).contains(&"feed_apnews".to_string()));
    // Turning news back on does not undo the block.
    quips.set_source_topic(ANA, "news", true).await.unwrap();
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert!(!authors(&feed).contains(&"feed_apnews".to_string()));

    // Ben turns politics on and creators off.
    let topics = quips.set_source_topic(BEN, "politics", true).await.unwrap();
    assert!(topics.iter().any(|t| t.topic.as_str() == "politics" && t.enabled));
    quips.set_source_topic(BEN, "creators", false).await.unwrap();
    let feed = quips.feed(BEN, FeedTab::Following, None).await.unwrap();
    assert!(authors(&feed).contains(&"feed_whitehouse".to_string()));
    assert!(!authors(&feed).contains(&"feed_caseyneistat".to_string()));

    // A feed switched off leaves every list, threads included.
    sqlx::query("UPDATE quip_source SET enabled = false WHERE profile_id = $1")
        .bind(politics)
        .execute(&pool)
        .await
        .unwrap();
    let feed = quips.feed(BEN, FeedTab::Latest, None).await.unwrap();
    assert!(!authors(&feed).contains(&"feed_whitehouse".to_string()));

    // Starter follows do not count against the follow limit.
    quips.follow(BEN, &quips.profile(ANA, "me").await.unwrap().handle, true).await.unwrap();
}

struct FakeSite(std::sync::Mutex<Vec<FetchedPost>>, Presence);

impl SourceClient for FakeSite {
    async fn fetch(&self, source: &DueSource) -> Result<Vec<FetchedPost>, FetchError> {
        if source.platform == "x" {
            return Err(FetchError::NotConfigured("the paid X API"));
        }
        if source.feed_ref == "ref-broken" {
            return Err(FetchError::Failed("answered 500".into()));
        }
        Ok(self.0.lock().unwrap().clone())
    }
    async fn presence(&self, _post: &StoredPost) -> Presence {
        self.1
    }
}

/// Must-not-break: nothing doubles, one broken source never stops the rest,
/// and a deleted original disappears.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn feeder_never_doubles_and_takes_down_deleted_posts(pool: PgPool) {
    setup(&pool).await;
    let quips = on(&pool);
    let casey = source(&pool, "caseyneistat", "Casey Neistat", "youtube", "creators").await;
    source(&pool, "broken", "Broken Site", "rss", "news").await;
    source(&pool, "elonmusk", "Elon Musk", "x", "tech_ai").await;
    let site = FakeSite(
        std::sync::Mutex::new(vec![fetched("a", 10), fetched("b", 20), fetched("a", 10)]),
        Presence::Gone,
    );
    let feeder = SourceFeeder::new(PgSourceStore::new(pool.clone()), site);
    let first = feeder.round().await.unwrap();
    assert_eq!(first.read, 1);
    assert_eq!(first.failed, 2);
    assert_eq!(first.added, 2);

    // Read again: due now, same posts, nothing new.
    sqlx::query("UPDATE quip_source SET next_fetch_at = now()")
        .execute(&pool)
        .await
        .unwrap();
    let again = feeder.round().await.unwrap();
    assert_eq!(again.added, 0);
    assert!(!add_post(&pool, casey, "a", 10).await, "a second copy is refused");
    let stored: i64 = sqlx::query_scalar("SELECT count(*) FROM quip WHERE author_id = $1")
        .bind(casey)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(stored, 2);

    // The failure is recorded and waits longer next time; X waits a day.
    let (fails, error): (i32, Option<String>) = sqlx::query_as(
        "SELECT fail_count, last_error FROM quip_source s JOIN quip_profile p ON p.id = s.profile_id WHERE p.handle = 'feed_broken'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(fails, 2);
    assert!(error.unwrap().contains("500"));

    // The originals are deleted: once checked, they leave Quips.
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    let ids: Vec<Uuid> = feed.quips.iter().map(|q| q.id).collect();
    assert_eq!(ids.len(), 2);
    sqlx::query("UPDATE quip_source_item SET checked_at = now() - interval '7 hours'")
        .execute(&pool)
        .await
        .unwrap();
    let checked = feeder.round().await.unwrap();
    assert_eq!(checked.removed, 2);
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert!(feed.quips.iter().all(|q| q.author.source.is_none()));
    assert!(matches!(
        quips.thread(ANA, ids[0], None).await,
        Err(QuipsError::NotFound)
    ));
}

/// With the switch off, source feeds do not show anywhere.
#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn switched_off_shows_no_source_feeds(pool: PgPool) {
    let quips = setup(&pool).await;
    let casey = source(&pool, "caseyneistat", "Casey Neistat", "youtube", "creators").await;
    add_post(&pool, casey, "a", 1).await;
    let feed = quips.feed(ANA, FeedTab::Latest, None).await.unwrap();
    assert!(feed.quips.iter().all(|q| q.author.source.is_none()));
    assert!(matches!(
        quips.profile(ANA, "feed_caseyneistat").await,
        Err(QuipsError::NotFound)
    ));
    assert!(quips.source_topics(ANA).await.unwrap().is_empty());
    let found = quips.search(ANA, "Video", None).await.unwrap();
    assert!(found.quips.quips.is_empty());
}
