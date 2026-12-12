use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use serde_json::json;

use super::*;

fn store(pool: PgPool) -> PgAppWebhookStore {
    PgAppWebhookStore::new(pool, AesKey::try_from(vec![7; 32]).unwrap())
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
    let owner = MacroUserIdStr::parse_from_str("macro|hooks@example.com")
        .unwrap()
        .into_owned();
    assert!(!store.registered(&owner, "stripe").await.unwrap());
    let endpoint = WebhookEndpoint {
        id: quewd_uuid::generate_uuid_v7(),
        owner: owner.clone(),
        app: "stripe".to_owned(),
        secret: Some("whsec_plain".to_owned()),
    };
    store.save(&endpoint, "we_1").await.unwrap();
    assert!(store.registered(&owner, "stripe").await.unwrap());
    assert_eq!(store.find(endpoint.id).await.unwrap(), Some(endpoint.clone()));

    // The secret is not kept in the clear.
    let sealed: Vec<u8> = sqlx::query_scalar!(
        "SELECT secret FROM app_webhook_endpoints WHERE id = $1",
        endpoint.id
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    assert!(!sealed.windows(5).any(|window| window == b"whsec"));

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
async fn an_endpoint_without_a_secret_is_kept_and_has_none(pool: PgPool) {
    let store = store(pool);
    let endpoint = WebhookEndpoint {
        id: quewd_uuid::generate_uuid_v7(),
        owner: MacroUserIdStr::parse_from_str("macro|hooks@example.com")
            .unwrap()
            .into_owned(),
        app: "stripe".to_owned(),
        secret: None,
    };
    store.save(&endpoint, "").await.unwrap();
    assert_eq!(store.find(endpoint.id).await.unwrap().unwrap().secret, None);
}
