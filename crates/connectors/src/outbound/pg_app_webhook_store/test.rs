use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use serde_json::json;

use super::*;

fn store(pool: PgPool) -> PgAppWebhookStore {
    PgAppWebhookStore::new(pool, AesKey::try_from(vec![7; 32]).unwrap())
}

fn hooks_owner() -> MacroUserIdStr<'static> {
    MacroUserIdStr::parse_from_str("macro|hooks@example.com")
        .unwrap()
        .into_owned()
}

fn endpoint(secret: Option<&str>) -> WebhookEndpoint {
    WebhookEndpoint {
        id: quewd_uuid::generate_uuid_v7(),
        owner: hooks_owner(),
        app: "stripe".to_owned(),
        secret: secret.map(str::to_owned),
    }
}

fn event(delivery_id: &str) -> PushedEvent {
    PushedEvent {
        delivery_id: delivery_id.to_owned(),
        kind: "charge.succeeded".to_owned(),
        item_id: "ch_1".to_owned(),
        title: None,
        updated_at: Some("1765450000".to_owned()),
        payload: Some(json!({ "id": "ch_1" })),
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn secrets_are_sealed_and_deliveries_kept_once_until_admitted(pool: PgPool) {
    let store = store(pool.clone());
    let owner = hooks_owner();
    assert!(!store.registered(&owner, "stripe").await.unwrap());
    let endpoint = endpoint(Some("whsec_plain"));
    assert!(store.reserve(&endpoint).await.unwrap());
    // Reserved is registered: nobody asks Stripe for a second one.
    assert!(store.registered(&owner, "stripe").await.unwrap());
    assert!(!store.reserve(&self::endpoint(None)).await.unwrap());
    store.complete(&endpoint, Some("we_1")).await.unwrap();
    assert_eq!(
        store.find(endpoint.id).await.unwrap(),
        Some(endpoint.clone())
    );
    assert_eq!(
        store.endpoints().await.unwrap(),
        vec![(endpoint.clone(), Some("we_1".to_owned()))]
    );

    // The secret is not kept in the clear, and opens for its own row only.
    let sealed: Vec<u8> = sqlx::query_scalar!(
        "SELECT secret FROM app_webhook_endpoints WHERE id = $1",
        endpoint.id
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(!sealed.windows(5).any(|window| window == b"whsec"));
    assert!(store.open(quewd_uuid::generate_uuid_v7(), &sealed).is_err());

    assert!(store.receive(endpoint.id, &event("evt_1")).await.unwrap());
    assert!(!store.receive(endpoint.id, &event("evt_1")).await.unwrap());
    let pending = store.pending(10).await.unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].owner, owner);
    assert_eq!(pending[0].event, event("evt_1"));
    assert_eq!(pending[0].event_id.get_version_num(), 7);
    store.admitted(endpoint.id, "evt_1").await.unwrap();
    assert!(store.pending(10).await.unwrap().is_empty());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_failing_delivery_backs_off_and_old_ones_and_removed_endpoints_are_forgotten(
    pool: PgPool,
) {
    let store = store(pool.clone());
    let endpoint = endpoint(None);
    assert!(store.reserve(&endpoint).await.unwrap());
    assert_eq!(store.find(endpoint.id).await.unwrap().unwrap().secret, None);
    assert!(store.receive(endpoint.id, &event("evt_1")).await.unwrap());
    assert!(store.receive(endpoint.id, &event("evt_2")).await.unwrap());

    // A delivery admission cannot take waits, so the next one goes first.
    store.failed(endpoint.id, "evt_1").await.unwrap();
    let pending = store.pending(10).await.unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].event.delivery_id, "evt_2");

    // Deliveries past 30 days are forgotten.
    sqlx::query!(
        "UPDATE app_webhook_deliveries SET received_at = NOW() - INTERVAL '31 days' WHERE delivery_id = 'evt_2'"
    )
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(store.purge().await.unwrap(), 1);

    // Removing the endpoint forgets it and what came to it.
    store.remove(endpoint.id).await.unwrap();
    assert_eq!(store.find(endpoint.id).await.unwrap(), None);
    assert!(store.endpoints().await.unwrap().is_empty());
    let left: i64 = sqlx::query_scalar!(r#"SELECT COUNT(*) AS "n!" FROM app_webhook_deliveries"#)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(left, 0);
}
