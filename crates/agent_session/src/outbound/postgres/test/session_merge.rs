//! Suggesting and merging past chats over a real database. Every chat here is synthetic.

use std::sync::{Arc, Mutex};

use agent_fold::domain::model::{
    Author, FoldedMessage, MessagePart, StopReason as TurnStopReason, TurnId, TurnSignal,
};
use agent_fold::domain::ports::FoldedMessageRepo;
use agent_runtime_protocol::domain::action::AgentActionId;
use ai_billing::DisabledAiAdmissionService;
use ai_usage::UsageContext;
use feature_flags::outbound::fake::FakeFeatureFlags;
use feature_flags::{FlagSnapshot, FlagValue};

use super::*;
use crate::domain::ports::SessionTurnObserver;
use crate::domain::session_merge::{
    MODEL_CALLS_PER_CHAT, MergeCheck, SESSION_MERGE_FLAG, SessionMergeRepo, SessionMergeService,
    SuggestMergesAfterReplies, TopicChat, TopicJudge,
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

/// Says every past chat it is shown is the same work, or fails.
#[derive(Clone, Default)]
struct EagerJudge {
    shown: Arc<Mutex<Vec<Vec<String>>>>,
    unsure: bool,
    failing: bool,
}

impl EagerJudge {
    fn shown(&self) -> Vec<Vec<String>> {
        self.shown.lock().unwrap().clone()
    }
}

impl TopicJudge for EagerJudge {
    async fn propose(
        &self,
        _usage: UsageContext,
        _current: &TopicChat,
        past: &[TopicChat],
    ) -> Result<Vec<usize>, rootcause::Report> {
        self.shown
            .lock()
            .unwrap()
            .push(past.iter().map(|chat| chat.name.clone()).collect());
        if self.failing {
            return Err(rootcause::report!("the model is away"));
        }
        Ok((0..past.len()).collect())
    }

    async fn confirm(
        &self,
        _usage: UsageContext,
        _current: &TopicChat,
        past: &TopicChat,
    ) -> Result<Option<String>, rootcause::Report> {
        Ok((!self.unsure).then(|| format!("Covered {}.", past.name)))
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

fn service(
    pool: &PgPool,
    judge: &EagerJudge,
    on: &[&str],
) -> SessionMergeService<Repo, SameConversation, EagerJudge, FakeFeatureFlags, RecordingRealtime> {
    SessionMergeService::new(
        test_repo(pool),
        SameConversation,
        judge.clone(),
        Some(flags(on)),
        Arc::new(DisabledAiAdmissionService),
        RecordingRealtime::new(),
    )
}

/// What happens after a reply in `chat`.
async fn check(pool: &PgPool, judge: &EagerJudge, chat: AgentSessionId) -> MergeCheck {
    service(pool, judge, &[OWNER, OTHER])
        .check(chat)
        .await
        .expect("a check")
}

/// A suggestion written straight to the store, past every rule.
#[allow(clippy::disallowed_methods, reason = "test setup")]
async fn plant(pool: &PgPool, session: AgentSessionId, past: AgentSessionId) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query(
        "DELETE FROM agent_session_merge_suggestion WHERE session_id = $1 AND accepted IS NULL",
    )
    .bind(session.as_uuid())
    .execute(pool)
    .await
    .expect("make room for the suggestion");
    sqlx::query(
        "INSERT INTO agent_session_merge_suggestion (id, session_id, past_id, past_modified_at, summary)
         SELECT $1, $2, id, modified_at, 'notes' FROM agent_session WHERE id = $3",
    )
    .bind(id)
    .bind(session.as_uuid())
    .bind(past.as_uuid())
    .execute(pool)
    .await
    .expect("plant a suggestion");
    id
}

fn turn_ended(stop: TurnStopReason, notification_noop: bool) -> TurnSignal {
    TurnSignal::TurnEnded {
        notification_noop,
        turn: TurnId(1),
        action_id: None,
        stop,
        last_text: None,
    }
}

/// Say yes to the suggestion waiting in `chat`.
async fn say_yes(repo: &Repo, chat: AgentSessionId) -> Option<AgentSessionId> {
    let suggestion = repo.suggestion(chat).await.unwrap().expect("a suggestion");
    repo.accept(chat, suggestion.id).await.unwrap()
}

async fn suggested(repo: &Repo, chat: AgentSessionId) -> Option<AgentSessionId> {
    repo.suggestion(chat)
        .await
        .unwrap()
        .map(|suggestion| suggestion.past_id)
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

// What must not break: nothing merges without a yes, another person's chat is
// never suggested or merged, and a no stays a no.

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn nothing_merges_without_a_yes(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let past = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let judge = EagerJudge::default();

    assert_eq!(check(&pool, &judge, current).await, MergeCheck::Suggested);
    assert_eq!(check(&pool, &judge, current).await, MergeCheck::Waiting);
    assert!(!archived(&repo, past).await, "only asked");
    assert!(!archived(&repo, current).await);
    assert_eq!(repo.merges(current).await.unwrap(), Default::default());
    assert!(repo.undelivered(current).await.unwrap().is_empty());

    // Only the suggestion shown in this chat is a yes.
    assert_eq!(repo.accept(current, Uuid::new_v4()).await.unwrap(), None);
    let suggestion = repo.suggestion(current).await.unwrap().unwrap();
    assert_eq!(suggestion.past_name, "Header colour");
    assert_eq!(repo.accept(past, suggestion.id).await.unwrap(), None);
    assert!(!archived(&repo, past).await);

    assert_eq!(
        repo.accept(current, suggestion.id).await.unwrap(),
        Some(past)
    );
    assert!(archived(&repo, past).await);
    assert!(!archived(&repo, current).await);
    assert_eq!(
        repo.accept(current, suggestion.id).await.unwrap(),
        None,
        "pressed twice, merged once"
    );
    assert_eq!(repo.merges(current).await.unwrap().merged_in.len(), 1);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn another_persons_chat_is_never_suggested_or_merged(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    insert_user(&pool, OTHER).await;
    let mine = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let theirs = chat(&pool, &repo, bot, OTHER, "Header fix", 60).await;
    // Even when everyone who can open one can open the other.
    for id in [mine, theirs] {
        set(&pool, id, "DELETE FROM entity_access WHERE entity_id = $1").await;
    }

    let judge = EagerJudge::default();
    assert_eq!(check(&pool, &judge, mine).await, MergeCheck::NoPastChats);
    assert!(judge.shown().is_empty(), "never even compared");
    assert_eq!(suggested(&repo, mine).await, None);

    // Even if a suggestion for it got into the store.
    let planted = plant(&pool, mine, theirs).await;
    assert_eq!(suggested(&repo, mine).await, None);
    assert_eq!(repo.accept(mine, planted).await.unwrap(), None);
    assert!(!archived(&repo, theirs).await);
    assert!(!archived(&repo, mine).await);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_no_stays_a_no(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let past = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let judge = EagerJudge::default();
    check(&pool, &judge, current).await;
    let suggestion = repo.suggestion(current).await.unwrap().unwrap();
    repo.decline(current, suggestion.id).await.unwrap();

    assert_eq!(suggested(&repo, current).await, None);
    assert!(!archived(&repo, past).await);
    assert_eq!(repo.accept(current, suggestion.id).await.unwrap(), None);
    // Asked again from scratch, after both chats moved on.
    set(
        &pool,
        current,
        "DELETE FROM agent_session_merge_check WHERE agent_session_id = $1",
    )
    .await;
    set(
        &pool,
        past,
        "UPDATE agent_session SET modified_at = NOW() - INTERVAL '30 hours' WHERE id = $1",
    )
    .await;
    assert_eq!(check(&pool, &judge, current).await, MergeCheck::NoPastChats);
    let planted = plant(&pool, current, past).await;
    assert_eq!(repo.accept(current, planted).await.unwrap(), None);

    // Nor the other way round, once the person is back in the past chat.
    set(
        &pool,
        past,
        "UPDATE agent_session SET modified_at = NOW() WHERE id = $1",
    )
    .await;
    set(
        &pool,
        current,
        "UPDATE agent_session SET modified_at = NOW() - INTERVAL '60 hours' WHERE id = $1",
    )
    .await;
    assert_eq!(check(&pool, &judge, past).await, MergeCheck::NoPastChats);
    assert!(!archived(&repo, current).await);

    // Another past chat may still be suggested.
    let other = chat(&pool, &repo, bot, OWNER, "Header size", 60).await;
    assert_eq!(check(&pool, &judge, past).await, MergeCheck::Suggested);
    assert_eq!(suggested(&repo, past).await, Some(other));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_reply_is_checked_on_its_own_task(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let past = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let after_reply = |stop, notification_noop| {
        let tasks = tokio_util::task::TaskTracker::new();
        let observer = SuggestMergesAfterReplies::new(
            service(&pool, &EagerJudge::default(), &[OWNER]),
            tasks.clone(),
            tokio_util::sync::CancellationToken::new(),
        );
        observer.signal(current, turn_ended(stop, notification_noop));
        async move {
            tasks.close();
            tasks.wait().await;
        }
    };
    after_reply(TurnStopReason::Cancelled, false).await;
    after_reply(TurnStopReason::EndTurn, true).await;
    assert_eq!(suggested(&repo, current).await, None, "no reply yet");
    after_reply(TurnStopReason::EndTurn, false).await;
    assert_eq!(suggested(&repo, current).await, Some(past));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn only_a_chat_idle_for_a_day_is_a_past_one(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let recent = chat(&pool, &repo, bot, OWNER, "Header fix again", 23).await;
    assert_eq!(
        check(&pool, &EagerJudge::default(), current).await,
        MergeCheck::NoPastChats
    );
    let planted = plant(&pool, current, recent).await;
    assert_eq!(repo.accept(current, planted).await.unwrap(), None);
    assert!(!archived(&repo, recent).await);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_suggestion_is_dropped_once_the_past_chat_moves(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    for (why, sql) in [
        (
            "active again",
            "UPDATE agent_session SET modified_at = NOW() WHERE id = $1",
        ),
        (
            "changed since it was compared",
            "UPDATE agent_session SET modified_at = NOW() - INTERVAL '30 hours' WHERE id = $1",
        ),
        (
            "running",
            "UPDATE agent_session SET turn_state = 'running' WHERE id = $1",
        ),
        (
            "archived",
            "UPDATE agent_session SET archived_by = 'user', archived_at = NOW() WHERE id = $1",
        ),
        ("deleted", "DELETE FROM agent_session WHERE id = $1"),
    ] {
        let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
        let past = chat(&pool, &repo, bot, OWNER, why, 60).await;
        assert_eq!(
            check(&pool, &EagerJudge::default(), current).await,
            MergeCheck::Suggested,
            "{why}"
        );
        let suggestion = repo.suggestion(current).await.unwrap().unwrap();
        set(&pool, past, sql).await;
        assert_eq!(suggested(&repo, current).await, None, "{why}");
        assert_eq!(
            repo.accept(current, suggestion.id).await.unwrap(),
            None,
            "{why}"
        );
        assert!(
            repo.merges(current).await.unwrap().merged_in.is_empty(),
            "{why}"
        );
        for id in [current, past] {
            set(&pool, id, "DELETE FROM agent_session WHERE id = $1").await;
        }
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_reply_in_the_past_chat_withdraws_the_question_elsewhere(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let past = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    check(&pool, &EagerJudge::default(), current).await;
    assert!(repo.withdraw_stale(past).await.unwrap().is_empty());
    set(
        &pool,
        past,
        "UPDATE agent_session SET modified_at = NOW() WHERE id = $1",
    )
    .await;
    assert_eq!(repo.withdraw_stale(past).await.unwrap(), vec![current]);
    assert!(repo.withdraw_stale(past).await.unwrap().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn asks_about_one_past_chat_at_a_time(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let first = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let second = chat(&pool, &repo, bot, OWNER, "Header size", 90).await;
    let judge = EagerJudge::default();
    check(&pool, &judge, current).await;
    let candidate = repo
        .past_chats(&repo.open_chat(current).await.unwrap().unwrap())
        .await
        .unwrap()
        .into_iter()
        .find(|past| past.id == second)
        .unwrap();
    assert!(!repo.suggest(current, &candidate, "notes").await.unwrap());
    assert_eq!(say_yes(&repo, current).await, Some(first));
    assert!(repo.suggest(current, &candidate, "notes").await.unwrap());
    assert_eq!(say_yes(&repo, current).await, Some(second));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn undo_puts_every_merged_chat_back(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let older = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let oldest = chat(&pool, &repo, bot, OWNER, "Header size", 90).await;
    let places = [
        modified_at(&repo, older).await,
        modified_at(&repo, oldest).await,
    ];
    for past in [older, oldest] {
        let planted = plant(&pool, current, past).await;
        assert_eq!(repo.accept(current, planted).await.unwrap(), Some(past));
        assert!(archived(&repo, past).await);
    }

    let mut restored = repo.undo_merges(current).await.unwrap();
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
    assert!(repo.merges(current).await.unwrap().merged_in.is_empty());
    // Put back by a person, so never suggested again.
    assert_eq!(
        check(&pool, &EagerJudge::default(), current).await,
        MergeCheck::NoPastChats
    );
    assert!(
        repo.undo_merges(current).await.unwrap().is_empty(),
        "safe to repeat"
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn records_the_merge_and_hands_its_summary_over_once(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let past = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let place = modified_at(&repo, current).await;
    check(&pool, &EagerJudge::default(), current).await;
    say_yes(&repo, current).await;

    let merges = repo.merges(current).await.unwrap();
    assert_eq!(merges.merged_into, None);
    assert_eq!(merges.merged_in.len(), 1);
    assert_eq!(merges.merged_in[0].merged_id, past);
    assert_eq!(merges.merged_in[0].merged_name, "Header colour");
    assert_eq!(
        repo.merges(past)
            .await
            .unwrap()
            .merged_into
            .unwrap()
            .survivor_id,
        current
    );
    assert_eq!(
        modified_at(&repo, current).await,
        place,
        "the list does not move"
    );

    let waiting = repo.undelivered(current).await.unwrap();
    assert_eq!(waiting.len(), 1);
    assert_eq!(waiting[0].summary, "Covered Header colour.");
    assert!(repo.undelivered(past).await.unwrap().is_empty());
    // Sharing the surviving chat keeps the private notes out of it.
    set(&pool, current, "INSERT INTO entity_access (entity_id, entity_type, source_id, source_type, access_level) VALUES ($1, 'agent_session', 'macro|another-chat-owner@example.com', 'user', 'view')").await;
    assert!(repo.undelivered(current).await.unwrap().is_empty());
    set(&pool, current, "DELETE FROM entity_access WHERE entity_id = $1 AND source_id = 'macro|another-chat-owner@example.com'").await;
    repo.mark_delivered(&[waiting[0].id]).await.unwrap();
    assert!(repo.undelivered(current).await.unwrap().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn restoring_a_merged_chat_undoes_its_merge(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    let past = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    check(&pool, &EagerJudge::default(), current).await;
    say_yes(&repo, current).await;

    AgentSessionRepo::set_archived(&repo, past, false)
        .await
        .unwrap();
    assert!(repo.merges(current).await.unwrap().merged_in.is_empty());
    assert!(repo.undelivered(current).await.unwrap().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn leaves_alone_every_chat_that_is_not_a_plain_idle_one(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    insert_user(&pool, OTHER).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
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
        assert_eq!(
            check(&pool, &EagerJudge::default(), current).await,
            MergeCheck::NoPastChats,
            "{why}"
        );
        let planted = plant(&pool, current, other).await;
        assert_eq!(repo.accept(current, planted).await.unwrap(), None, "{why}");
        assert!(!archived(&repo, other).await, "{why}");
        set(&pool, other, "DELETE FROM agent_session WHERE id = $1").await;
    }
    // The same pair merges once nothing sets it apart, and a pinned chat the
    // person is working in is still one to merge into.
    set(&pool, current, "INSERT INTO favorite (user_id, entity_type, entity_id) SELECT owner_id, 'agent_session', id::text FROM agent_session WHERE id = $1").await;
    set(
        &pool,
        current,
        "UPDATE agent_session SET turn_state = 'running' WHERE id = $1",
    )
    .await;
    let plain = chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let planted = plant(&pool, current, plain).await;
    assert_eq!(repo.accept(current, planted).await.unwrap(), Some(plain));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn off_for_everyone_until_turned_on(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let judge = EagerJudge::default();
    assert_eq!(
        service(&pool, &judge, &[]).check(current).await.unwrap(),
        MergeCheck::Off
    );
    assert_eq!(suggested(&repo, current).await, None);
    assert!(judge.shown().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn asks_the_model_again_only_when_something_relevant_changed(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let judge = EagerJudge {
        unsure: true,
        ..Default::default()
    };
    assert_eq!(check(&pool, &judge, current).await, MergeCheck::NoMatch);
    assert_eq!(check(&pool, &judge, current).await, MergeCheck::Unchanged);
    assert_eq!(judge.shown().len(), 1);

    // Another chat became a past one.
    chat(&pool, &repo, bot, OWNER, "Header size", 24).await;
    assert_eq!(check(&pool, &judge, current).await, MergeCheck::NoMatch);
    assert_eq!(judge.shown().len(), 2);

    // The chat turned to something else.
    for n in 0..MODEL_CALLS_PER_CHAT {
        sqlx::query!(
            "UPDATE agent_session SET name = $2 WHERE id = $1",
            current.as_uuid(),
            format!("Header {n}"),
        )
        .execute(&pool)
        .await
        .unwrap();
        check(&pool, &judge, current).await;
    }
    let calls = sqlx::query_scalar!(
        "SELECT model_calls FROM agent_session_merge_check WHERE agent_session_id = $1",
        current.as_uuid(),
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(calls, MODEL_CALLS_PER_CHAT, "never more than the limit");
    assert!(judge.shown().len() < 8, "{:?}", judge.shown());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_failed_check_is_tried_again(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot = create_test_bot(&pool).await;
    let current = chat(&pool, &repo, bot, OWNER, "Header fix", 0).await;
    chat(&pool, &repo, bot, OWNER, "Header colour", 60).await;
    let failing = EagerJudge {
        failing: true,
        ..Default::default()
    };
    service(&pool, &failing, &[OWNER])
        .check(current)
        .await
        .expect_err("the model is away");
    assert_eq!(
        check(&pool, &EagerJudge::default(), current).await,
        MergeCheck::Suggested
    );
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
