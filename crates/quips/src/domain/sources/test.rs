use super::*;

fn post(id: &str, hours_ago: i64) -> FetchedPost {
    FetchedPost {
        external_id: id.to_string(),
        url: format!("https://example.com/{id}"),
        text: None,
        title: Some(format!("Title {id}")),
        preview_image_url: None,
        published_at: Utc::now() - chrono::Duration::hours(hours_ago),
        likes: None,
        replies: None,
        views: None,
    }
}

#[test]
fn picks_only_new_recent_posts_once() {
    let now = Utc::now();
    let posts = vec![
        post("a", 1),
        post("b", 2),
        post("a", 1),
        post("old", 24 * 30),
        post("known", 3),
    ];
    let picked = pick_new(posts, &["known".to_string()], now);
    let ids: Vec<&str> = picked.iter().map(|p| p.external_id.as_str()).collect();
    assert_eq!(ids, vec!["a", "b"]);
}

#[test]
fn takes_at_most_a_few_per_read() {
    let posts = (0..20).map(|i| post(&i.to_string(), i)).collect();
    assert_eq!(pick_new(posts, &[], Utc::now()).len(), NEW_PER_READ);
}

#[test]
fn long_text_is_cut_to_a_quip() {
    let mut p = post("x", 1);
    p.text = Some("word ".repeat(100));
    let body = body_for(&p);
    assert!(body.chars().count() <= MAX_BODY);
    assert!(body.ends_with('…'));
}

#[test]
fn title_is_the_body_when_there_is_no_text() {
    assert_eq!(body_for(&post("v", 1)), "Title v");
}

#[test]
fn backoff_grows_and_stops_at_a_day() {
    assert_eq!(backoff(0), Duration::from_secs(15 * 60));
    assert_eq!(backoff(1), Duration::from_secs(30 * 60));
    assert_eq!(backoff(30), Duration::from_secs(24 * 60 * 60));
}

#[test]
fn ids_sort_by_the_original_time_and_never_lie_ahead() {
    let now = Utc::now();
    let earlier = quip_id_at(now - chrono::Duration::hours(5), now);
    let later = quip_id_at(now - chrono::Duration::hours(1), now);
    assert!(earlier < later);
    let future = quip_id_at(now + chrono::Duration::days(3), now);
    let (secs, nanos) = future.get_timestamp().expect("v7").to_unix();
    assert!(i64::try_from(secs).expect("secs") * 1000 + i64::from(nanos / 1_000_000) <= now.timestamp_millis());
}
