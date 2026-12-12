use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use quewd_uuid::generate_uuid_v7;
use serde_json::{Value, json};

use super::*;

const USER: &str = "macro|poll@example.com";

async fn routine(pool: &PgPool, owner: &str, enabled: bool, filters: Value) {
    sqlx::query!(
        r#"
        INSERT INTO scheduled_action
            (id, owner, name, kind, task, enabled, trigger_type, event_filters, event_activated_at)
        VALUES ($1, $2, 'app poll test', 'Agent', '{}', $3, 'events', $4, NOW())
        "#,
        generate_uuid_v7(),
        owner,
        enabled,
        filters,
    )
    .execute(pool)
    .await
    .unwrap();
}

fn item(id: &str, updated_at: Option<&str>) -> PolledItem {
    PolledItem {
        id: id.to_owned(),
        updated_at: updated_at.map(str::to_owned),
        title: None,
        raw: json!({ "id": id }),
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn watched_apps_come_from_enabled_personal_routines(pool: PgPool) {
    let store = PgAppPollStore::new(pool.clone());
    routine(&pool, USER, true, json!([{ "events": ["app"], "app": { "app": "linear" } }])).await;
    routine(&pool, USER, true, json!([
        { "events": ["app"], "app": { "app": "linear", "kinds": ["created"] } },
        { "events": ["app"], "app": { "app": "notion" } },
    ]))
    .await;
    routine(&pool, USER, false, json!([{ "events": ["app"], "app": { "app": "stripe" } }])).await;
    routine(&pool, USER, true, json!([{ "events": ["document.created"] }])).await;
    routine(
        &pool,
        "01234567-89ab-cdef-0123-456789abcdef",
        true,
        json!([{ "events": ["app"], "app": { "app": "trello" } }]),
    )
    .await;

    let watched: Vec<(String, String)> = store
        .watched()
        .await
        .unwrap()
        .into_iter()
        .map(|(owner, app)| (owner.as_ref().to_owned(), app))
        .collect();
    assert_eq!(
        watched,
        vec![
            (USER.to_owned(), "linear".to_owned()),
            (USER.to_owned(), "notion".to_owned()),
        ]
    );
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn looks_are_remembered_per_owner_and_app(pool: PgPool) {
    let store = PgAppPollStore::new(pool);
    let owner = MacroUserIdStr::parse_from_str(USER).unwrap().into_owned();
    assert_eq!(store.seen(&owner, "linear").await.unwrap(), None);

    // An empty first look still counts as a look.
    store.record(&owner, "linear", &[]).await.unwrap();
    assert_eq!(store.seen(&owner, "linear").await.unwrap(), Some(SeenItems::new()));

    store
        .record(&owner, "linear", &[item("a", Some("t1")), item("b", None)])
        .await
        .unwrap();
    store.record(&owner, "linear", &[item("a", Some("t2"))]).await.unwrap();
    let seen = store.seen(&owner, "linear").await.unwrap().unwrap();
    assert_eq!(seen.get("a"), Some(&Some("t2".to_owned())));
    assert_eq!(seen.get("b"), Some(&None));
    assert_eq!(store.seen(&owner, "notion").await.unwrap(), None);
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn one_replica_at_a_time_claims_an_app_and_a_claim_is_not_a_look(pool: PgPool) {
    let store = PgAppPollStore::new(pool.clone());
    let owner = MacroUserIdStr::parse_from_str(USER).unwrap().into_owned();
    assert!(store.claim(&owner, "linear").await.unwrap());
    // Another replica in the same round is refused.
    assert!(!store.claim(&owner, "linear").await.unwrap());
    // Another app is its own claim.
    assert!(store.claim(&owner, "notion").await.unwrap());
    // Claimed but never looked at: the next look is still the first.
    assert_eq!(store.seen(&owner, "linear").await.unwrap(), None);
    store.record(&owner, "linear", &[]).await.unwrap();
    assert_eq!(store.seen(&owner, "linear").await.unwrap(), Some(SeenItems::new()));
    assert!(!store.claim(&owner, "linear").await.unwrap());

    // Once the lease has run out, the next round may claim it again.
    sqlx::query!(
        "UPDATE app_poll_looks SET claimed_at = NOW() - INTERVAL '10 minutes' WHERE app = 'linear'"
    )
    .execute(&pool)
    .await
    .unwrap();
    assert!(store.claim(&owner, "linear").await.unwrap());
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn a_change_keeps_its_event_id_and_old_ids_are_forgotten(pool: PgPool) {
    let store = PgAppPollStore::new(pool.clone());
    let owner = MacroUserIdStr::parse_from_str(USER).unwrap().into_owned();
    let first = store.event_id(&owner, "linear", "a", "updated", "t1").await.unwrap();
    assert_eq!(first.get_version_num(), 7);
    assert_eq!(store.event_id(&owner, "linear", "a", "updated", "t1").await.unwrap(), first);
    // Another time, kind or item is another change.
    for (item, kind, version) in [("a", "updated", "t2"), ("a", "created", "t1"), ("b", "updated", "t1")] {
        assert_ne!(store.event_id(&owner, "linear", item, kind, version).await.unwrap(), first);
    }
    // An id twice in one look is recorded once, as first given.
    store
        .record(&owner, "linear", &[item("a", Some("t1")), item("a", Some("t9"))])
        .await
        .unwrap();
    let seen = store.seen(&owner, "linear").await.unwrap().unwrap();
    assert_eq!(seen.get("a"), Some(&Some("t1".to_owned())));

    sqlx::query!("UPDATE app_poll_events SET created_at = NOW() - INTERVAL '31 days' WHERE version = 't2'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(store.purge().await.unwrap(), 1);
}
