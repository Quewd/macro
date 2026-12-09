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
    sqlx::query!(
        "INSERT INTO agent_session_log (id, agent_session_id, direction, content, created_at) \
         VALUES ($1, $2, 'to_server', '{}'::jsonb, now() - make_interval(mins => $3::int))",
        macro_uuid::generate_uuid_v7(),
        session,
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
