use super::*;

const PROD: Timings = Timings::PRODUCTION;

struct Group;

impl crate::GroupName for Group {
    const GROUP_NAME: &'static str = "group";
}

fn subscribed(now: Instant) -> Watch {
    let mut watch = Watch::default();
    watch.subscribed("group", &["topic"], now);
    watch
}

#[test]
fn a_member_with_partitions_never_rejoins() {
    let start = Instant::now();
    let mut watch = subscribed(start);
    watch.assigned();
    assert_eq!(watch.check(start + PROD.rejoin_after * 10), Verdict::Wait);
}

#[test]
fn a_member_given_no_partitions_is_still_in_the_group() {
    // More members than partitions: the group assigns this one nothing.
    let start = Instant::now();
    let mut watch = subscribed(start);
    watch.assigned();
    assert_eq!(watch.check(start + PROD.rejoin_after * 2), Verdict::Wait);
}

#[test]
fn a_member_that_lost_its_partitions_waits_out_a_normal_rebalance() {
    let start = Instant::now();
    let mut watch = subscribed(start);
    watch.assigned();
    watch.unassigned(start);
    assert_eq!(
        watch.check(start + PROD.rejoin_after - Duration::from_secs(1)),
        Verdict::Wait
    );
}

#[test]
fn a_member_left_out_of_its_group_rejoins() {
    let start = Instant::now();
    let mut watch = subscribed(start);
    watch.assigned();
    watch.unassigned(start);
    assert_eq!(
        watch.check(start + PROD.rejoin_after),
        Verdict::Rejoin(PROD.rejoin_after)
    );
}

#[test]
fn a_member_that_never_got_its_first_assignment_rejoins() {
    let start = Instant::now();
    let mut watch = subscribed(start);
    assert_eq!(
        watch.check(start + PROD.rejoin_after + Duration::from_secs(5)),
        Verdict::Rejoin(PROD.rejoin_after + Duration::from_secs(5))
    );
}

#[test]
fn getting_partitions_back_in_time_cancels_the_rejoin() {
    let start = Instant::now();
    let mut watch = subscribed(start);
    watch.unassigned(start);
    watch.assigned();
    assert_eq!(watch.check(start + PROD.rejoin_after * 2), Verdict::Wait);
}

#[test]
fn an_unreachable_group_is_retried_once_per_grace_period_not_in_a_loop() {
    let start = Instant::now();
    let mut watch = subscribed(start);
    let first = start + PROD.rejoin_after;
    assert!(matches!(watch.check(first), Verdict::Rejoin(_)));
    assert_eq!(watch.check(first + PROD.check_every), Verdict::Wait);
    assert!(matches!(
        watch.check(first + PROD.rejoin_after),
        Verdict::Rejoin(_)
    ));
}

#[test]
fn repeated_revokes_keep_the_first_loss_time() {
    let start = Instant::now();
    let mut watch = subscribed(start);
    watch.assigned();
    watch.unassigned(start);
    watch.unassigned(start + Duration::from_secs(30));
    assert!(matches!(
        watch.check(start + PROD.rejoin_after),
        Verdict::Rejoin(_)
    ));
}

#[test]
fn an_unsubscribed_consumer_is_never_rejoined() {
    // Ungrouped consumers assign partitions by hand and never subscribe.
    let start = Instant::now();
    let mut watch = Watch::default();
    watch.unassigned(start);
    assert_eq!(watch.check(start + PROD.rejoin_after * 2), Verdict::Wait);
}

#[test]
fn the_production_wait_outlasts_a_slow_eager_rebalance() {
    // librdkafka's own default, which grouped consumers keep.
    let native = crate::grouped_config::<Group>("broker:9092")
        .create_native_config()
        .expect("native config");
    let max_poll: u64 = native
        .get("max.poll.interval.ms")
        .expect("max.poll.interval.ms")
        .parse()
        .expect("milliseconds");
    assert_eq!(Watch::default().timings, PROD);
    assert!(PROD.rejoin_after > Duration::from_millis(max_poll));
    assert!(PROD.check_every * 10 <= PROD.rejoin_after);
}
