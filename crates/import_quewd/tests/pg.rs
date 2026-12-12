//! Runs against a real Postgres holding the `foreign_entity` migration.
//! `QUEWD_TEST_DATABASE_URL=postgres://... cargo test -p import_quewd --features pg --test pg`
#![cfg(feature = "pg")]
use async_trait::async_trait;
use import_quewd::pg::PgLinkStore;
use import_quewd::*;
use serde_json::{Value, json};

#[derive(Clone)]
struct Fx;
fn fx(n: &str) -> Value {
    serde_json::from_str(
        &std::fs::read_to_string(format!("{}/fixtures/{n}.json", env!("CARGO_MANIFEST_DIR")))
            .unwrap(),
    )
    .unwrap()
}
#[async_trait]
impl QuewdSource for Fx {
    async fn call(&self, tool: &str, _a: Value) -> Result<Value, SourceError> {
        Ok(match tool {
            "list_brands" => fx("list_brands"),
            "list_projects" => json!([]),
            "list_library_folders" => {
                let mut v = fx("list_library_folders");
                for f in v["folders"].as_array_mut().into_iter().flatten() {
                    f.as_object_mut()
                        .unwrap()
                        .insert("parentId".into(), Value::Null);
                }
                v
            }
            "list_library_files" => fx("list_library_files"),
            "list_tasks" => fx("list_tasks"),
            _ => return Err(SourceError::Other),
        })
    }
}

#[tokio::test]
async fn second_sync_adds_no_foreign_entity_rows() {
    #[expect(
        clippy::disallowed_methods,
        reason = "the test runner sets the database URL"
    )]
    let url = std::env::var("QUEWD_TEST_DATABASE_URL").expect("set QUEWD_TEST_DATABASE_URL");
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    let (a, b) = ("macro|pgtest-a@example.com", "macro|pgtest-b@example.com");
    // only this test's two users are cleared, never other rows
    let owners = vec![a.to_string(), b.to_string()];
    sqlx::query!("DELETE FROM foreign_entity WHERE foreign_entity_source = 'quewd' AND stored_for_id = ANY($1)", &owners)
        .execute(&pool).await.unwrap();
    let store = PgLinkStore::new(pool.clone());
    let r = QuewdReader::new(Fx);
    let count = |who: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar!(r#"SELECT count(*) AS "n!" FROM foreign_entity WHERE foreign_entity_source='quewd' AND stored_for_id=$1"#, who)
            .fetch_one(&pool).await.unwrap()
        }
    };
    let first = sync_once(&r, &store, a).await.unwrap();
    let n = count(a).await;
    assert_eq!(n as usize, first.created);
    let second = sync_once(&r, &store, a).await.unwrap();
    assert_eq!((second.created, second.updated, second.removed), (0, 0, 0));
    assert_eq!(count(a).await, n);
    // a second user gets their own rows; the first user's are untouched
    sync_once(&r, &store, b).await.unwrap();
    assert_eq!((count(a).await, count(b).await), (n, n));
    // a bad listing aborts and leaves the table alone
    struct Bad;
    #[async_trait]
    impl QuewdSource for Bad {
        async fn call(&self, _: &str, _: Value) -> Result<Value, SourceError> {
            Ok(json!({"error":"x"}))
        }
    }
    assert!(sync_once(&QuewdReader::new(Bad), &store, a).await.is_err());
    assert_eq!(count(a).await, n);
}
