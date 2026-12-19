//! A turn run for an `@` mention in a channel is not a journaled
//! conversation turn. When its replica is lost the pending reply must still
//! be resumed or settled, never left on "working".

use super::*;
use crate::domain::conversation_turns::MAX_AUTO_RESUMES;
use crate::domain::inflight_turns::InFlightTurnStore;
use quewd_db_migrator::MACRO_DB_MIGRATIONS;

fn staged(pool: &sqlx::PgPool) -> Arc<crate::outbound::inflight_turns::PgInFlightTurnStore> {
    let store = Arc::new(crate::outbound::inflight_turns::PgInFlightTurnStore::new(
        pool.clone(),
    ));
    STAGED_INFLIGHT.with(|staged| *staged.borrow_mut() = Some(store.clone()));
    store
}

/// Lose the replica running `session_id`'s turn: it forgets the turn and the
/// turn has been silent past the stall window.
async fn lose_the_replica(
    service: &TestHarness,
    announcer: &AnnouncerMock,
    pool: &sqlx::PgPool,
    session_id: AgentSessionId,
    steps: usize,
) {
    wait_for_steps(service, announcer, session_id, steps).await;
    service.inner.busy.take(session_id);
    service.inner.projections.clear();
    sqlx::query!(
        "UPDATE agent_inflight_turns SET updated_at = now() - interval '3 minutes' WHERE session_id = $1",
        session_id.as_uuid()
    )
    .execute(pool)
    .await
    .unwrap();
}

async fn recover_until_prompts(service: &TestHarness, agent: &FakeAgent, count: usize) {
    tokio::time::timeout(std::time::Duration::from_secs(10), async {
        loop {
            service.recover_conversations().await.unwrap();
            if prompts(agent).len() >= count {
                break;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("recovery never sent prompt {count}"));
}

fn failed_replies(announcer: &AnnouncerMock) -> usize {
    announcer
        .resolved()
        .iter()
        .filter(|reply| reply.outcome == ReplyOutcome::Failed)
        .count()
        + announcer
            .presented()
            .iter()
            .filter(|reply| reply.outcome == Some(ReplyOutcome::Failed))
            .count()
}

/// Must not break: a channel `@` mention whose replica is lost is resumed
/// (bounded) with its reply still working, and past the limit the reply is
/// settled with a failure instead of spinning forever.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_mention_turn_lost_with_its_replica_resumes_then_settles_its_reply(pool: sqlx::PgPool) {
    let store = staged(&pool);
    let (service, _repo, containers, announcer, _) = harness();
    let id = AgentSessionId::new();
    let command = chat_open_command();
    let original = mention_origin(&command).content.clone();
    let container = session_with_a_running_turn(&service, &containers, id, command).await;
    let agent = container.agent();
    says(&agent, "Checking the tests first.");
    runs(&agent, "t1", "in_progress", "cargo test");
    finishes(&agent, "t1");
    let announced = announcer.announced().len();
    assert_eq!(announced, 1, "the mention is announced once");
    let first = service
        .inner
        .busy
        .turn(id)
        .expect("the turn is running")
        .action_id;
    assert!(
        store.get(first).await.unwrap().is_some(),
        "the running thread turn is recorded beyond this replica"
    );

    for loss in 1..=MAX_AUTO_RESUMES as usize {
        lose_the_replica(&service, &announcer, &pool, id, 1).await;
        recover_until_prompts(&service, &agent, loss + 1).await;
        let text = serde_json::to_string(&prompts(&agent)[loss]).unwrap();
        assert!(
            text.contains("do not run them again") && !text.contains(&original),
            "the agent gets the continuation, not the message again: {text}"
        );
        assert_eq!(
            announcer.announced().len(),
            announced,
            "no second announcement"
        );
        assert_eq!(
            failed_replies(&announcer),
            0,
            "no failure while resumes remain"
        );
        for _ in 0..3 {
            service.recover_conversations().await.unwrap();
        }
        assert_eq!(prompts(&agent).len(), loss + 1, "one dispatch per loss");
    }
    let log: String = (0..3)
        .map(|index| serde_json::to_string(&prompts(&agent)[index]).unwrap())
        .collect();
    assert_eq!(
        log.matches(&original).count(),
        1,
        "the message is logged once"
    );

    // Past the limit the reply is settled, not left spinning.
    lose_the_replica(&service, &announcer, &pool, id, 1).await;
    service.recover_conversations().await.unwrap();
    assert_eq!(prompts(&agent).len(), 3, "no third resume");
    eventually("the reply is settled with a failure", || {
        failed_replies(&announcer) >= 1
    })
    .await;
    let left: i64 = sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM agent_inflight_turns WHERE session_id = $1"#,
        id.as_uuid()
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(left, 0, "nothing is left to recover twice");
}

/// A tool call with no result has an unknown outcome: not re-run, and the
/// reply is settled so the user can ask again.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_mention_turn_lost_in_a_tool_call_is_settled_not_rerun(pool: sqlx::PgPool) {
    let _store = staged(&pool);
    let (service, _repo, containers, announcer, _) = harness();
    let id = AgentSessionId::new();
    let container =
        session_with_a_running_turn(&service, &containers, id, chat_open_command()).await;
    let agent = container.agent();
    runs(&agent, "t1", "in_progress", "send-the-invoice");
    lose_the_replica(&service, &announcer, &pool, id, 1).await;
    for _ in 0..5 {
        service.recover_conversations().await.unwrap();
    }
    assert_eq!(prompts(&agent).len(), 1, "the unknown call is not re-run");
    eventually("the reply is settled with a failure", || {
        failed_replies(&announcer) >= 1
    })
    .await;
}

/// A resume recorded but never dispatched (the replica died in between) is
/// not left holding the reply: after 5 minutes it is settled with a failure.
#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_resume_that_never_dispatched_settles_the_reply(pool: sqlx::PgPool) {
    let store = staged(&pool);
    let (service, _repo, containers, announcer, _) = harness();
    let id = AgentSessionId::new();
    let container =
        session_with_a_running_turn(&service, &containers, id, chat_open_command()).await;
    let agent = container.agent();
    let action = service.inner.busy.turn(id).expect("running").action_id;
    let mut record = store.get(action).await.unwrap().expect("recorded");
    service.inner.busy.take(id);
    service.inner.projections.clear();
    record.dispatched = false;
    record.resume_attempts = 1;
    store.put(&record).await.unwrap();
    sqlx::query!(
        "UPDATE agent_inflight_turns SET updated_at = now() - interval '45 seconds' WHERE session_id = $1",
        id.as_uuid()
    )
    .execute(&pool)
    .await
    .unwrap();
    service.recover_conversations().await.unwrap();
    assert_eq!(
        failed_replies(&announcer),
        0,
        "still within the dispatch grace"
    );
    sqlx::query!(
        "UPDATE agent_inflight_turns SET updated_at = now() - interval '6 minutes' WHERE session_id = $1",
        id.as_uuid()
    )
    .execute(&pool)
    .await
    .unwrap();
    service.recover_conversations().await.unwrap();
    eventually("the reply is settled with a failure", || {
        failed_replies(&announcer) >= 1
    })
    .await;
    assert_eq!(prompts(&agent).len(), 1, "nothing is sent");
    assert!(store.get(action).await.unwrap().is_none());
}
