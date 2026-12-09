//! Runs against a real Postgres holding the `foreign_entity` migration.
//! `QUEWD_TEST_DATABASE_URL=postgres://... cargo test -p import_quewd --features pg --test pg`
#![cfg(feature = "pg")]
use async_trait::async_trait;
use import_quewd::pg::PgLinkStore;
use import_quewd::*;
use serde_json::{json, Value};
use uuid::Uuid;

struct Fx;
fn fx(n: &str) -> Value {
    serde_json::from_str(&std::fs::read_to_string(format!("{}/fixtures/{n}.json", env!("CARGO_MANIFEST_DIR"))).unwrap()).unwrap()
}
#[async_trait]
impl QuewdSource for Fx {
    async fn call(&self, tool: &str, a: Value) -> Result<Value, SourceError> {
        Ok(match tool {
            "list_brands" => fx("list_brands"),
            "list_projects" => json!([]),
            "list_library_folders" if a["parent_path"] == "" => fx("list_library_folders"),
            "list_library_folders" => json!({"folders": []}),
            "list_library_files" if a["folderId"] == "cmw5nvevi000009jq113a2iw6" => fx("list_library_files"),
            "list_library_files" => json!({"files": []}),
            "list_tasks" => fx("list_tasks"),
            _ => return Err(SourceError::Other),
        })
    }
}

#[tokio::test]
async fn second_sync_adds_no_foreign_entity_rows() {
    let url = std::env::var("QUEWD_TEST_DATABASE_URL").expect("set QUEWD_TEST_DATABASE_URL");
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_source = 'quewd'").execute(&pool).await.unwrap();
    let store = PgLinkStore::new(pool.clone(), "macro|test@example.com");
    let owner = Uuid::from_u128(9);
    let r = QuewdReader::new(ReadOnlySource(Fx));
    let count = || async { sqlx::query_scalar::<_, i64>("SELECT count(*) FROM foreign_entity WHERE foreign_entity_source='quewd'").fetch_one(&pool).await.unwrap() };
    let first = sync_once(&r, &store, &owner).await.unwrap();
    let n = count().await;
    assert_eq!(n as usize, first.created);
    let second = sync_once(&r, &store, &owner).await.unwrap();
    assert_eq!((second.created, second.updated, second.removed), (0, 0, 0));
    assert_eq!(count().await, n);
}
