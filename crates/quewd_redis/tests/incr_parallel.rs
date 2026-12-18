//! Needs a Redis; set `REDIS_TEST_URL` (for example `redis://127.0.0.1:56379`).
//! Without it these tests say so and pass, so a plain `cargo test` still runs.

use quewd_redis::incr::{decr_floor_zero, incr_with_expiry_returning};

fn client() -> Option<redis::Client> {
    let Ok(url) = std::env::var("REDIS_TEST_URL") else {
        eprintln!("REDIS_TEST_URL not set; skipping");
        return None;
    };
    Some(redis::Client::open(url).expect("valid redis url"))
}

/// The lockout relies on this: 200 parallel guesses each get their own
/// number back, so only the first ten can pass a limit of ten.
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn parallel_increments_each_get_a_different_count() {
    let Some(client) = client() else { return };
    let key = format!("test_incr_parallel:{}", std::process::id());

    let mut tasks = Vec::new();
    for _ in 0..200 {
        let client = client.clone();
        let key = key.clone();
        tasks.push(tokio::spawn(async move {
            incr_with_expiry_returning(&client, &key, 60).await.unwrap()
        }));
    }
    let mut counts = Vec::new();
    for task in tasks {
        counts.push(task.await.unwrap());
    }
    counts.sort_unstable();
    assert_eq!(counts, (1..=200).collect::<Vec<i64>>());
    // Only ten of the two hundred were inside a limit of ten.
    assert_eq!(counts.iter().filter(|count| **count <= 10).count(), 10);

    let _: () = redis::cmd("DEL")
        .arg(&key)
        .query_async(&mut client.get_multiplexed_async_connection().await.unwrap())
        .await
        .unwrap();
}

#[tokio::test]
async fn giving_back_a_slot_never_goes_below_zero() {
    let Some(client) = client() else { return };
    let key = format!("test_decr_floor:{}", std::process::id());

    assert_eq!(
        incr_with_expiry_returning(&client, &key, 60).await.unwrap(),
        1
    );
    decr_floor_zero(&client, &key).await.unwrap();
    decr_floor_zero(&client, &key).await.unwrap();
    assert_eq!(
        incr_with_expiry_returning(&client, &key, 60).await.unwrap(),
        1
    );

    let _: () = redis::cmd("DEL")
        .arg(&key)
        .query_async(&mut client.get_multiplexed_async_connection().await.unwrap())
        .await
        .unwrap();
}
