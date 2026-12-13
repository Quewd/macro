//! Merging past chats over a real database. Every chat here is synthetic.

use std::sync::{Arc, Mutex};

use agent_fold::domain::model::{Author, FoldedMessage, MessagePart, TurnId};
use agent_fold::domain::ports::FoldedMessageRepo;
use agent_runtime_protocol::domain::action::AgentActionId;
use ai_billing::DisabledAiAdmissionService;
use ai_usage::UsageContext;
use feature_flags::outbound::fake::FakeFeatureFlags;
use feature_flags::{FlagSnapshot, FlagValue};

use super::*;
use crate::domain::session_merge::{
    MergeRound, SESSION_MERGE_FLAG, SessionMergeRepo, SessionMergeService, TopicChat, TopicJudge,
};
use crate::testing::RecordingRealtime;

const OTHER: &str = "macro|another-chat-owner@example.com";

type Repo = PgAgentSessionRepo<PgBotsRepo>;

/// Every chat says the same thing, so only the rules keep chats apart.
#[derive(Clone)]
struct SameConversation;

impl FoldedMessageRepo for SameConversation {
    async fn messages(
        &self,
        _session: AgentSessionId,
    ) -> Result<Vec<FoldedMessage>, rootcause::Report> {
        let message = |author, text: &str| FoldedMessage {
            id: TurnId(0),
            author,
            request_id: None,
            parts: non_empty::NonEmpty::new(vec![MessagePart::Text { text: text.into() }])
                .expect("one part"),
            stop: None,
            pending: false,
            posted_at: None,
        };
        Ok(vec![
            message(Author::User { user_id: None }, "fix the header"),
            message(Author::Agent, "The header is fixed."),
        ])
    }

    async fn next_turn_id(
        &self,
        _session: AgentSessionId,
        _action: Option<AgentActionId>,
    ) -> Result<TurnId, rootcause::Report> {
        Ok(TurnId(1))
    }
}

/// Says every chat it is shown is the same, or fails.
#[derive(Clone, Default)]
struct EagerJudge {
    shown: Arc<Mutex<Vec<Vec<String>>>>,
    unsure: bool,
    failing: bool,
}

impl TopicJudge for EagerJudge {
    async fn propose(
        &self,
        _usage: UsageContext,
        chats: &[TopicChat],
    ) -> Result<Vec<Vec<usize>>, rootcause::Report> {
        if self.failing {
            return Err(rootcause::report!("the model is away"));
        }
        self.shown
            .lock()
            .unwrap()
            .push(chats.iter().map(|chat| chat.name.clone()).collect());
        Ok(vec![(0..chats.len()).collect()])
    }

    async fn confirm(
        &self,
        _usage: UsageContext,
        _survivor: &TopicChat,
        other: &TopicChat,
    ) -> Result<Option<String>, rootcause::Report> {
        Ok((!self.unsure).then(|| format!("Covered {}.", other.name)))
    }
}

fn flags(on: &[&str]) -> FakeFeatureFlags {
    let mut flags = FakeFeatureFlags::default();
    for user in [OWNER, OTHER] {
        flags.set(
            user_id(user),
            Ok(FlagSnapshot::new([(
                SESSION_MERGE_FLAG.to_owned(),
                FlagValue::Boolean(on.contains(&user)),
            )])),
        );
    }
    flags
}

async fn run(pool: &PgPool, judge: &EagerJudge, on: &[&str]) -> MergeRound {
    SessionMergeService::new(
        test_repo(pool),
        SameConversation,
        judge.clone(),
        Some(flags(on)),
        Arc::new(DisabledAiAdmissionService),
        RecordingRealtime::new(),
    )
    .run_round()
    .await
    .expect("a merge round")
}

/// A chat of `owner`, last active `hours` ago.
#[allow(clippy::disallowed_methods, reason = "test setup")]
async fn chat(
    pool: &PgPool,
    repo: &Repo,
    bot: BotId,
    owner: &str,
    name: &str,
    hours: i32,
) -> AgentSessionId {
    let mut params = new_session(bot, None, None);
    params.owner_id = Owner::User(user_id(owner));
    let id = create_session(repo, params).await.id;
    sqlx::query(
        "UPDATE agent_session SET name = $2, modified_at = NOW() - make_interval(hours => $3),
            created_at = NOW() - make_interval(hours => $3 + 1) WHERE id = $1",
    )
    .bind(id.as_uuid())
    .bind(name)
    .bind(hours)
    .execute(pool)
    .await
    .expect("age the chat");
    id
}

#[allow(clippy::disallowed_methods, reason = "each test sets its own SQL")]
async fn set(pool: &PgPool, id: AgentSessionId, sql: &str) {
    sqlx::query(sql)
        .bind(id.as_uuid())
        .execute(pool)
        .await
        .expect("prepare the chat");
}

async fn archived(repo: &Repo, id: AgentSessionId) -> bool {
    AgentSessionRepo::get(repo, id)
        .await
        .expect("the chat still exists")
        .archived
        .is_some()
}

async fn modified_at(repo: &Repo, id: AgentSessionId) -> DateTime<Utc> {
    AgentSessionRepo::get(repo, id).await.unwrap().modified_at
}

// The one thing that must not break: a merge never touches another person's
// chat, never touches a chat active within 24 hours, and an undo puts every
// merged chat back.

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn never_merges_another_persons_chat(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    insert_user(&pool, OTHER).await;
    let mine = chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    let theirs = chat(&pool, &repo, bot, OTHER, "Header fix", 40).await;

    let judge = EagerJudge::default();
    run(&pool, &judge, &[OWNER, OTHER]).await;
    assert!(!archived(&repo, mine).await);
    assert!(!archived(&repo, theirs).await);

    // Even asked for directly, with everyone able to open both.
    set(
        &pool,
        mine,
        "DELETE FROM entity_access WHERE entity_id = $1",
    )
    .await;
    set(
        &pool,
        theirs,
        "DELETE FROM entity_access WHERE entity_id = $1",
    )
    .await;
    assert!(!repo.merge(mine, theirs, "notes").await.unwrap());
    assert!(!archived(&repo, theirs).await);
    assert!(
        judge.shown.lock().unwrap().is_empty(),
        "never even compared"
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn never_touches_a_chat_active_within_a_day(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let active = chat(&pool, &repo, bot, OWNER, "Header fix", 23).await;
    let past = chat(&pool, &repo, bot, OWNER, "Header fix again", 30).await;

    run(&pool, &EagerJudge::default(), &[OWNER]).await;
    assert!(!archived(&repo, active).await);
    assert!(!archived(&repo, past).await);
    // Neither into it nor from it.
    assert!(!repo.merge(active, past, "notes").await.unwrap());
    assert!(!repo.merge(past, active, "notes").await.unwrap());
    assert!(!archived(&repo, active).await);
    assert!(!archived(&repo, past).await);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn undo_puts_every_merged_chat_back(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let newest = chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    let older = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let oldest = chat(&pool, &repo, bot, OWNER, "Header size", 90).await;
    let places = [
        modified_at(&repo, older).await,
        modified_at(&repo, oldest).await,
    ];

    assert_eq!(run(&pool, &EagerJudge::default(), &[OWNER]).await.merged, 2);
    assert!(!archived(&repo, newest).await, "the most recent one stays");
    assert!(archived(&repo, older).await);
    assert!(archived(&repo, oldest).await);

    let mut restored = repo.undo_merges(newest).await.unwrap();
    restored.sort_by_key(|id| id.as_uuid());
    let mut expected = vec![older, oldest];
    expected.sort_by_key(|id| id.as_uuid());
    assert_eq!(restored, expected);
    assert!(!archived(&repo, older).await);
    assert!(!archived(&repo, oldest).await);
    assert_eq!(
        [
            modified_at(&repo, older).await,
            modified_at(&repo, oldest).await
        ],
        places,
        "each is back in its own place in the list"
    );
    assert!(repo.merges(newest).await.unwrap().merged_in.is_empty());

    // Put back by a person, so never merged again, even once changed.
    sqlx::query!("DELETE FROM agent_session_merge_judgement")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(run(&pool, &EagerJudge::default(), &[OWNER]).await.merged, 0);
    assert!(!archived(&repo, older).await);
    assert!(
        repo.undo_merges(newest).await.unwrap().is_empty(),
        "safe to repeat"
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn records_the_merge_and_hands_its_summary_over_once(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let newest = chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    let older = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let place = modified_at(&repo, newest).await;
    run(&pool, &EagerJudge::default(), &[OWNER]).await;

    let merges = repo.merges(newest).await.unwrap();
    assert_eq!(merges.merged_into, None);
    assert_eq!(merges.merged_in.len(), 1);
    assert_eq!(merges.merged_in[0].merged_id, older);
    assert_eq!(merges.merged_in[0].merged_name, "Header colour");
    assert_eq!(
        repo.merges(older)
            .await
            .unwrap()
            .merged_into
            .unwrap()
            .survivor_id,
        newest
    );
    assert_eq!(
        modified_at(&repo, newest).await,
        place,
        "the list does not move"
    );

    let waiting = repo.undelivered(newest).await.unwrap();
    assert_eq!(waiting.len(), 1);
    assert_eq!(waiting[0].summary, "Covered Header colour.");
    assert!(repo.undelivered(older).await.unwrap().is_empty());
    // Sharing the surviving chat keeps the private notes out of it.
    set(&pool, newest, "INSERT INTO entity_access (entity_id, entity_type, source_id, source_type, access_level) VALUES ($1, 'agent_session', 'macro|another-chat-owner@example.com', 'user', 'view')").await;
    assert!(repo.undelivered(newest).await.unwrap().is_empty());
    set(&pool, newest, "DELETE FROM entity_access WHERE entity_id = $1 AND source_id = 'macro|another-chat-owner@example.com'").await;
    repo.mark_delivered(&[waiting[0].id]).await.unwrap();
    assert!(repo.undelivered(newest).await.unwrap().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn restoring_a_merged_chat_undoes_its_merge(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let newest = chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    let older = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    run(&pool, &EagerJudge::default(), &[OWNER]).await;

    AgentSessionRepo::set_archived(&repo, older, false)
        .await
        .unwrap();
    assert!(repo.merges(newest).await.unwrap().merged_in.is_empty());
    assert!(repo.undelivered(newest).await.unwrap().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn leaves_alone_every_chat_that_is_not_a_plain_idle_one(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    insert_user(&pool, OTHER).await;
    let kept = chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    for (why, sql) in [
        (
            "another repository",
            "UPDATE agent_session SET repo_url = 'https://example.test/other.git' WHERE id = $1",
        ),
        (
            "another harness",
            "UPDATE agent_session SET harness = 'another-harness' WHERE id = $1",
        ),
        (
            "other tools",
            "UPDATE agent_session SET mcp_scope = 'selected' WHERE id = $1",
        ),
        (
            "running",
            "UPDATE agent_session SET turn_state = 'running' WHERE id = $1",
        ),
        (
            "waiting for an answer",
            "UPDATE agent_session SET turn_state = 'blocked' WHERE id = $1",
        ),
        (
            "queued",
            "INSERT INTO agent_session_queue (agent_session_id, entries) VALUES ($1, '[{}]')",
        ),
        (
            "a routine's run",
            "UPDATE agent_session SET source = 'routine' WHERE id = $1",
        ),
        (
            "not in the list",
            "UPDATE agent_session SET visibility = 'unlisted' WHERE id = $1",
        ),
        (
            "a favorite",
            "INSERT INTO favorite (user_id, entity_type, entity_id) SELECT owner_id, 'agent_session', id::text FROM agent_session WHERE id = $1",
        ),
        (
            "the built-in assistant's thread",
            "INSERT INTO user_q_thread (user_id, session_id) SELECT owner_id, id FROM agent_session WHERE id = $1",
        ),
        (
            "shared with someone",
            "INSERT INTO entity_access (entity_id, entity_type, source_id, source_type, access_level) VALUES ($1, 'agent_session', 'macro|another-chat-owner@example.com', 'user', 'view')",
        ),
        (
            "shared with a team",
            "INSERT INTO entity_access (entity_id, entity_type, source_id, source_type, access_level) VALUES ($1, 'agent_session', '0b0e7a3e-58d7-4c7c-a0d2-3f9b1f0c1a11', 'team', 'view')",
        ),
    ] {
        let other = chat(&pool, &repo, bot, OWNER, why, 60).await;
        set(&pool, other, sql).await;
        // Some of these are changes of their own; the chat stays a past one.
        set(
            &pool,
            other,
            "UPDATE agent_session SET modified_at = NOW() - INTERVAL '60 hours' WHERE id = $1",
        )
        .await;
        assert!(!repo.merge(kept, other, "notes").await.unwrap(), "{why}");
        assert!(!archived(&repo, other).await, "{why}");
        set(&pool, other, "DELETE FROM agent_session WHERE id = $1").await;
    }
    // The same pair merges once nothing sets it apart.
    let plain = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    assert!(repo.merge(kept, plain, "notes").await.unwrap());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn off_for_everyone_until_turned_on(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    let older = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let judge = EagerJudge::default();
    assert_eq!(run(&pool, &judge, &[]).await, MergeRound::default());
    assert!(!archived(&repo, older).await);
    assert!(judge.shown.lock().unwrap().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn an_unsure_model_leaves_chats_alone_and_each_is_judged_once(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let newest = chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    let older = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let judge = EagerJudge {
        unsure: true,
        ..Default::default()
    };
    assert_eq!(run(&pool, &judge, &[OWNER]).await.comparisons, 1);
    assert_eq!(run(&pool, &judge, &[OWNER]).await.comparisons, 0);
    assert!(!archived(&repo, older).await);
    // A chat that changed is compared again.
    set(
        &pool,
        newest,
        "UPDATE agent_session SET modified_at = modified_at + INTERVAL '1 hour' WHERE id = $1",
    )
    .await;
    assert_eq!(run(&pool, &judge, &[OWNER]).await.comparisons, 1);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_failed_comparison_is_tried_again(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    chat(&pool, &repo, bot, OWNER, "Header fix", 30).await;
    chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let failing = EagerJudge {
        failing: true,
        ..Default::default()
    };
    assert_eq!(run(&pool, &failing, &[OWNER]).await.merged, 0);
    assert_eq!(run(&pool, &EagerJudge::default(), &[OWNER]).await.merged, 1);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn finds_only_the_owners_related_past_chats(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    insert_user(&pool, OTHER).await;
    let active = chat(&pool, &repo, bot, OWNER, "Header colours", 1).await;
    let related = chat(&pool, &repo, bot, OWNER, "Fix header spacing", 60).await;
    chat(&pool, &repo, bot, OWNER, "Invoice export", 60).await;
    chat(&pool, &repo, bot, OTHER, "Header colours", 60).await;
    let shared = chat(&pool, &repo, bot, OWNER, "Header on phones", 60).await;
    set(&pool, shared, "INSERT INTO entity_access (entity_id, entity_type, source_id, source_type, access_level) VALUES ($1, 'agent_session', 'macro|another-chat-owner@example.com', 'user', 'view')").await;

    let found = |caller: &'static str, topic: Option<&'static str>| {
        let repo = test_repo(&pool);
        async move {
            repo.related_chats(active, &user_id(caller), topic, 10)
                .await
                .unwrap()
                .into_iter()
                .map(|chat| chat.id)
                .collect::<Vec<_>>()
        }
    };
    assert_eq!(found(OWNER, None).await, vec![related]);
    assert_eq!(
        found(OWNER, Some("spacing of the page")).await,
        vec![related]
    );
    assert!(found(OWNER, Some("the")).await.is_empty());
    assert!(
        found(OTHER, None).await.is_empty(),
        "only for the chat's owner"
    );
}
