use anyhow::Context;

/// Increments a value in redis with the expiry
pub async fn incr_with_expiry(
    client: &redis::Client,
    key: &str,
    expiry_seconds: i64,
) -> anyhow::Result<()> {
    let mut redis_connection = client
        .get_multiplexed_async_connection()
        .await
        .context("unable to connect to redis")?;

    redis::pipe()
        .atomic()
        .incr(key, 1)
        .expire(key, expiry_seconds)
        .exec_async(&mut redis_connection)
        .await
        .with_context(|| format!("failed to increment and set expiry for key {}", key))?;

    Ok(())
}

/// Increments multiple values in redis with the provided expiry
pub async fn incr_with_expiry_bulk(
    client: &redis::Client,
    keys: &[String],
    expiry_seconds: i64,
) -> anyhow::Result<()> {
    let mut redis_connection = client
        .get_multiplexed_async_connection()
        .await
        .context("unable to connect to redis")?;

    for key in keys {
        redis::pipe()
            .atomic()
            .incr(key, 1)
            .expire(key, expiry_seconds)
            .exec_async(&mut redis_connection)
            .await
            .with_context(|| format!("failed to increment and set expiry for key {}", key))?;
    }

    Ok(())
}

/// Increments a value in redis with the expiry and returns what it is now.
/// Deciding from this number (rather than reading before and writing after)
/// is what stops parallel requests all seeing the old count.
pub async fn incr_with_expiry_returning(
    client: &redis::Client,
    key: &str,
    expiry_seconds: i64,
) -> anyhow::Result<i64> {
    let mut redis_connection = client
        .get_multiplexed_async_connection()
        .await
        .context("unable to connect to redis")?;

    let (count,): (i64,) = redis::pipe()
        .atomic()
        .incr(key, 1)
        .expire(key, expiry_seconds)
        .ignore()
        .query_async(&mut redis_connection)
        .await
        .with_context(|| format!("failed to increment and set expiry for key {}", key))?;

    Ok(count)
}

/// Takes one back off a counter, never leaving it at zero or below.
pub async fn decr_floor_zero(client: &redis::Client, key: &str) -> anyhow::Result<()> {
    let mut redis_connection = client
        .get_multiplexed_async_connection()
        .await
        .context("unable to connect to redis")?;

    let count: i64 = redis::cmd("DECR")
        .arg(key)
        .query_async(&mut redis_connection)
        .await
        .with_context(|| format!("failed to decrement key {}", key))?;
    if count <= 0 {
        let _: i64 = redis::cmd("DEL")
            .arg(key)
            .query_async(&mut redis_connection)
            .await
            .with_context(|| format!("failed to delete key {}", key))?;
    }
    Ok(())
}
