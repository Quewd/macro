use super::*;
use std::time::Duration;

fn session() -> AgentSessionNotificationRef {
    AgentSessionNotificationRef {
        session_id: Uuid::parse_str("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa").unwrap(),
        session_name: "Fix the flaky test".to_owned(),
        bot_id: Uuid::parse_str("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb").unwrap(),
        bot_name: "Claude Code".to_owned(),
        parent: None,
        channel_id: None,
        thread_id: None,
        announcement_message_id: None,
    }
}

fn eric() -> QuewdUserIdStr<'static> {
    QuewdUserIdStr::try_from_email("eric@quewd.local").unwrap()
}

fn candidate(kind: NudgeKind, turn_key: &str) -> NudgeCandidate {
    NudgeCandidate {
        kind,
        session: session(),
        turn: 3,
        turn_key: turn_key.to_owned(),
        excerpt: Some("Done.".to_owned()),
        recipients: vec![eric()],
    }
}

fn settled(planned: PlannedNotification) -> Notify<AgentSessionSettledMetadata> {
    match planned {
        PlannedNotification::Settled(notify) => notify,
        other => panic!("expected a settled nudge, got {other:?}"),
    }
}

#[test]
fn a_quiet_turn_nobody_looked_at_becomes_one_phone_nudge() {
    let notify = settled(plan_nudge(candidate(NudgeKind::Quiet, "turn-3")).unwrap());
    assert_eq!(
        notify.metadata.stop_reason,
        AgentSessionSettledMetadata::NUDGE
    );
    assert!(notify.metadata.reaches_phone());
    assert_eq!(notify.recipients, vec![eric()]);
    assert_eq!(notify.metadata.excerpt.as_deref(), Some("Done."));
}

#[test]
fn a_stalled_turn_becomes_one_went_quiet_alert() {
    let notify = settled(plan_nudge(candidate(NudgeKind::Stalled, "action-9")).unwrap());
    assert_eq!(
        notify.metadata.stop_reason,
        AgentSessionSettledMetadata::STALLED
    );
    assert!(notify.metadata.reaches_phone());
}

#[test]
fn the_same_turn_always_gets_the_same_id_so_it_is_sent_once() {
    let first = settled(plan_nudge(candidate(NudgeKind::Quiet, "turn-3")).unwrap());
    let again = settled(plan_nudge(candidate(NudgeKind::Quiet, "turn-3")).unwrap());
    let next_turn = settled(plan_nudge(candidate(NudgeKind::Quiet, "turn-4")).unwrap());
    let stalled = settled(plan_nudge(candidate(NudgeKind::Stalled, "turn-3")).unwrap());
    assert_eq!(first.notification_id, again.notification_id);
    assert_ne!(first.notification_id, next_turn.notification_id);
    assert_ne!(first.notification_id, stalled.notification_id);
}

#[test]
fn nobody_left_to_tell_plans_nothing() {
    let mut nobody = candidate(NudgeKind::Quiet, "turn-3");
    nobody.recipients.clear();
    assert!(plan_nudge(nobody).is_none());
}

#[test]
fn the_quiet_period_is_thirty_minutes_and_nudges_stop_after_an_hour() {
    // An hour, not a week: a deploy must not page a week of old turns.
    assert_eq!(NUDGE_QUIET_PERIOD, Duration::from_secs(30 * 60));
    assert_eq!(NUDGE_MAX_AGE, Duration::from_secs(60 * 60));
}
