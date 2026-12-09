use std::time::Duration;

use macro_db_migrator::MACRO_DB_MIGRATIONS;
use macro_uuid::Uuid;
use sqlx::PgPool;

use super::PgNudgeSource;
use crate::domain::nudges::NudgeKind;

const ERIC: &str = "macro|eric@quewd.local";

async fn bot(pool: &PgPool) -> Uuid {
    let id = macro_uuid::generate_uuid_v7();
    sqlx::query!(
        "INSERT INTO bots (id, kind, owner_user_id, name, handle) VALUES ($1, 'owned', $2, 'Claude Code', $3)",
        id,
        ERIC,
        format!("cc-{}", &id.to_string()[..8]),
    )
    .execute(pool)
        .await
        .unwrap();
    id
}

async fn session(pool: &PgPool, bot: Uuid, turn_state: &str) -> Uuid {
    let id = macro_uuid::generate_uuid_v7();
    sqlx::query!(
        "INSERT INTO agent_session (id, owner_id, bot_id, model, harness, workspace, for_warming, name, turn_state) \
         VALUES ($1, $2, $3, 'fixed', 'macrod', '/workspace', false, 'Fix the flaky test', $4)",
        id,
        ERIC,
        bot,
        turn_state,
    )
    .execute(pool)
    .await
    .unwrap();
    id
}

/// A notification about `session`, `minutes_ago`, for Eric, seen or not.
async fn notice(
    pool: &PgPool,
    session: Uuid,
    bot: Uuid,
    kind: &str,
    stop_reason: &str,
    minutes_ago: i64,
    seen: bool,
) -> Uuid {
    let id = macro_uuid::generate_uuid_v7();
    let metadata = serde_json::json!({
        "sessionId": session, "sessionName": "Fix the flaky test",
        "botId": bot.to_string(), "botName": "Claude Code",
        "turn": 2, "stopReason": stop_reason, "excerpt": "Done.", "question": "Merge?",
    });
    sqlx::query!(
        "INSERT INTO notification (id, notification_event_type, event_item_id, event_item_type, service_sender, metadata, created_at) \
         VALUES ($1, $2, $3, 'agent_session', 'agent_harness', $4, LOCALTIMESTAMP - make_interval(mins => $5::int))",
        id,
        kind,
        session.to_string(),
        metadata,
        minutes_ago as i32,
    )
    .execute(pool)
    .await
    .unwrap();
    sqlx::query!(
        "INSERT INTO user_notification (user_id, notification_id, state, seen_at) \
         VALUES ($1, $2, CASE WHEN $3 THEN 'seen'::notification_state ELSE 'unseen'::notification_state END, CASE WHEN $3 THEN LOCALTIMESTAMP END)",
        ERIC,
        id,
        seen,
    )
    .execute(pool)
    .await
    .unwrap();
    id
}

async fn log_entry(pool: &PgPool, session: Uuid, minutes_ago: i64) {
    log_frame(pool, session, minutes_ago, serde_json::json!({})).await;
}

/// A session update frame of `kind` (`tool_call`, `usage_update`, ...).
async fn log_update(
    pool: &PgPool,
    session: Uuid,
    minutes_ago: i64,
    kind: &str,
    status: Option<&str>,
) {
    let mut update = serde_json::json!({ "sessionUpdate": kind, "toolCallId": "t1" });
    if let Some(status) = status {
        update["status"] = status.into();
    }
    let frame = serde_json::json!({
        "type": "acp", "method": "session/update", "params": { "update": update },
    });
    log_frame(pool, session, minutes_ago, frame).await;
}

async fn log_frame(pool: &PgPool, session: Uuid, minutes_ago: i64, content: serde_json::Value) {
    sqlx::query!(
        "INSERT INTO agent_session_log (id, agent_session_id, direction, content, created_at) \
         VALUES ($1, $2, 'to_server', $3, now() - make_interval(mins => $4::int))",
        macro_uuid::generate_uuid_v7(),
        session,
        content,
        minutes_ago as i32,
    )
    .execute(pool)
    .await
    .unwrap();
}

fn source(pool: PgPool) -> PgNudgeSource {
    PgNudgeSource::new(pool).with_quiet_period(Duration::from_secs(30 * 60))
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn an_unseen_quiet_turn_is_nudged_after_thirty_minutes_and_not_before(pool: PgPool) {
    let bot = bot(&pool).await;
    let due = session(&pool, bot, "idle").await;
    let early = session(&pool, bot, "idle").await;
    let due_notice = notice(
        &pool,
        due,
        bot,
        "agent_session_settled",
        "end_turn",
        45,
        false,
    )
    .await;
    notice(
        &pool,
        early,
        bot,
        "agent_session_settled",
        "end_turn",
        10,
        false,
    )
    .await;

    let found = source(pool).candidates().await.unwrap();

    assert_eq!(found.len(), 1, "{found:#?}");
    assert_eq!(found[0].kind, NudgeKind::Quiet);
    assert_eq!(found[0].session.session_id, due);
    assert_eq!(found[0].turn_key, due_notice.to_string());
    assert_eq!(found[0].recipients.len(), 1);
    assert_eq!(found[0].excerpt.as_deref(), Some("Done."));
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn seen_asked_already_nudged_archived_or_week_old_turns_are_left_alone(pool: PgPool) {
    let bot = bot(&pool).await;
    let seen = session(&pool, bot, "idle").await;
    notice(
        &pool,
        seen,
        bot,
        "agent_session_settled",
        "end_turn",
        45,
        true,
    )
    .await;
    let asked = session(&pool, bot, "idle").await;
    notice(
        &pool,
        asked,
        bot,
        "agent_session_waiting_for_input",
        "end_turn",
        45,
        false,
    )
    .await;
    let nudged = session(&pool, bot, "idle").await;
    notice(
        &pool,
        nudged,
        bot,
        "agent_session_settled",
        "end_turn",
        90,
        false,
    )
    .await;
    notice(
        &pool,
        nudged,
        bot,
        "agent_session_settled",
        "nudge",
        50,
        false,
    )
    .await;
    let archived = session(&pool, bot, "idle").await;
    sqlx::query!(
        "UPDATE agent_session SET is_archived = true WHERE id = $1",
        archived
    )
    .execute(&pool)
    .await
    .unwrap();
    notice(
        &pool,
        archived,
        bot,
        "agent_session_settled",
        "end_turn",
        45,
        false,
    )
    .await;
    let old = session(&pool, bot, "idle").await;
    notice(
        &pool,
        old,
        bot,
        "agent_session_settled",
        "end_turn",
        8 * 24 * 60,
        false,
    )
    .await;
    let working_again = session(&pool, bot, "running").await;
    notice(
        &pool,
        working_again,
        bot,
        "agent_session_settled",
        "end_turn",
        45,
        false,
    )
    .await;
    log_entry(&pool, working_again, 1).await;

    let found = source(pool).candidates().await.unwrap();

    assert!(found.is_empty(), "{found:#?}");
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_running_turn_silent_for_thirty_minutes_is_stalled_once_per_turn(pool: PgPool) {
    let bot = bot(&pool).await;
    let stalled = session(&pool, bot, "running").await;
    log_entry(&pool, stalled, 40).await;
    let busy = session(&pool, bot, "running").await;
    log_entry(&pool, busy, 40).await;
    log_entry(&pool, busy, 2).await;
    let held = session(&pool, bot, "blocked").await;
    log_entry(&pool, held, 40).await;

    let found = source(pool.clone()).candidates().await.unwrap();

    assert_eq!(found.len(), 1, "{found:#?}");
    assert_eq!(found[0].kind, NudgeKind::Stalled);
    assert_eq!(found[0].session.session_id, stalled);
    assert_eq!(found[0].session.bot_name, "Claude Code");
    let again = source(pool).candidates().await.unwrap();
    assert_eq!(
        again[0].turn_key, found[0].turn_key,
        "the same stalled turn keys the same nudge, so it is sent once"
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_deploy_does_not_page_old_turns(pool: PgPool) {
    let bot = bot(&pool).await;
    let old_quiet = session(&pool, bot, "idle").await;
    notice(
        &pool,
        old_quiet,
        bot,
        "agent_session_settled",
        "end_turn",
        3 * 60,
        false,
    )
    .await;
    let old_stall = session(&pool, bot, "running").await;
    log_entry(&pool, old_stall, 3 * 60).await;

    let found = source(pool).candidates().await.unwrap();

    assert!(
        found.is_empty(),
        "three-hour-old turns are history: {found:#?}"
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_long_tool_call_is_working_not_stalled(pool: PgPool) {
    let bot = bot(&pool).await;
    // A build that has run 40 minutes without output; usage ticks after it
    // do not change that.
    let building = session(&pool, bot, "running").await;
    log_update(&pool, building, 40, "tool_call", Some("in_progress")).await;
    log_update(&pool, building, 35, "usage_update", None).await;
    // Its tool finished 40 minutes ago and nothing since: stalled, even
    // though usage and command lists kept arriving.
    let silent = session(&pool, bot, "running").await;
    log_update(&pool, silent, 41, "tool_call", Some("in_progress")).await;
    log_update(&pool, silent, 40, "tool_call_update", Some("completed")).await;
    log_update(&pool, silent, 2, "usage_update", None).await;
    log_update(&pool, silent, 1, "available_commands_update", None).await;
    let warming = session(&pool, bot, "running").await;
    sqlx::query!(
        "UPDATE agent_session SET for_warming = true WHERE id = $1",
        warming
    )
    .execute(&pool)
    .await
    .unwrap();
    log_entry(&pool, warming, 40).await;

    let found = source(pool).candidates().await.unwrap();

    let sessions: Vec<_> = found.iter().map(|c| c.session.session_id).collect();
    assert_eq!(sessions, vec![silent], "{found:#?}");
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn only_one_sweep_runs_at_a_time(pool: PgPool) {
    let mut held = pool.begin().await.unwrap();
    sqlx::query_scalar!("SELECT pg_try_advisory_xact_lock($1)", super::SWEEP_LOCK)
        .fetch_one(&mut *held)
        .await
        .unwrap();
    let bot = bot(&pool).await;
    let due = session(&pool, bot, "idle").await;
    notice(
        &pool,
        due,
        bot,
        "agent_session_settled",
        "end_turn",
        45,
        false,
    )
    .await;

    let sent = source(pool.clone())
        .sweep(&Counting::default())
        .await
        .unwrap();
    assert_eq!(sent, 0, "another replica holds the sweep");
    held.rollback().await.unwrap();
    let counting = Counting::default();
    assert_eq!(source(pool).sweep(&counting).await.unwrap(), 1);
    assert_eq!(counting.0.load(std::sync::atomic::Ordering::SeqCst), 1);
}

#[derive(Default)]
struct Counting(std::sync::atomic::AtomicUsize);

impl crate::domain::ports::AgentSessionNotifier for Counting {
    fn notify(
        &self,
        _notification: crate::domain::notifications::PlannedNotification,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + '_>> {
        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Box::pin(async {})
    }
}
