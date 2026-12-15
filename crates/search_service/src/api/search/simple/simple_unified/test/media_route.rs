//! The media search route against real Postgres (migrated), a real OpenSearch
//! with the k-NN plugin and the real CLIP text encoder, for imported
//! quewd.com files: the owner finds the file with its matching time, the other
//! user never does even when it is the nearest match, and once the link row is
//! gone nobody does.
//!
//! Needs, besides the database: `SEARCH_TEST_OPENSEARCH_URL` (k-NN plugin),
//! `MEDIA_QUERY_ENCODER_URL` (the search-index encoder), `MEDIA_SEARCH_INDEX`,
//! `MEDIA_MODEL_ID` and `MEDIA_EMBEDDING_DIM`, all set before the test starts.

use super::*;
use axum::body::Body;
use axum::http::Request;
use opensearch_client::media::{MediaKind, MediaSegmentDoc};
use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use sqlx::PgPool;
use tower::ServiceExt as _;

const A: &str = "macro|a@media.example";
const B: &str = "macro|b@media.example";
const INTERNAL_KEY: &str = "test-internal-key";
const MODEL: &str = "openai/clip-vit-base-patch32";

fn state(
    pool: PgPool,
    index: std::sync::Arc<opensearch_client::OpensearchClient>,
) -> SearchHandlerState {
    SearchHandlerState {
        db: readonly_pool::ReadOnlyPool(pool.clone()),
        crm_db: pool.clone(),
        opensearch_client: index,
        entity_access_service: std::sync::Arc::new(
            entity_access::domain::service::EntityAccessServiceImpl::new(
                entity_access::outbound::PgAccessRepository::new(pool),
            ),
        ),
        authorization_state: quewd_authorization::MacroAuthorizationState::new(
            std::sync::Arc::new(quewd_authorization::MacroAuthorizationServiceImpl::new(
                quewd_authorization::MacroAuthJwtValidator::new(
                    quewd_auth::middleware::decode_jwt::JwtValidationArgs::new_testing(),
                ),
                quewd_authorization::InternalAuthConfig {
                    api_key: INTERNAL_KEY.to_string(),
                    default_user_id: None,
                },
                quewd_authorization::NoBotAuthorizer,
                quewd_authorization::NoUserApiKeyAuthorizer,
            )),
        ),
        agent_session_search_metadata: std::sync::Arc::new(NoSessions),
        calendar_search_enabled: false,
        calendar_event_labels: std::sync::Arc::new(NoLabels),
        term_matching_rollout: std::sync::Arc::new(crate::LocalTermMatching),
        search_lanes: std::sync::Arc::new(one_at_a_time()),
        api_key_search_buckets: std::sync::Arc::new(FixedBucket::answering(Some(
            rate_limit::TokenBucketResult::Taken { remaining: 200 },
        ))),
        people_names: std::sync::Arc::new(NoPeople),
    }
}

async fn media_search(
    ctx: &SearchHandlerState,
    user: &str,
    query: &str,
) -> anyhow::Result<serde_json::Value> {
    let response = crate::api::router()
        .with_state(ctx.clone())
        .oneshot(
            Request::post("/media")
                .header("content-type", "application/json")
                .header(quewd_authorization::INTERNAL_API_KEY_HEADER, INTERNAL_KEY)
                .header(quewd_authorization::INTERNAL_MACRO_USER_ID_HEADER, user)
                .body(Body::from(serde_json::to_vec(
                    &serde_json::json!({ "query": query }),
                )?))?,
        )
        .await?;
    let status = response.status();
    let body = axum::body::to_bytes(response.into_body(), usize::MAX).await?;
    anyhow::ensure!(
        status.is_success(),
        "/media answered {status}: {}",
        String::from_utf8_lossy(&body)
    );
    Ok(serde_json::from_slice(&body)?)
}

/// The real text encoder's vector for `text`.
async fn encode(text: &str) -> anyhow::Result<Vec<f32>> {
    #[allow(clippy::disallowed_methods)]
    let url = std::env::var("MEDIA_QUERY_ENCODER_URL")?;
    let body: serde_json::Value = reqwest::Client::new()
        .post(format!("{url}/encode"))
        .json(&serde_json::json!({ "model_id": MODEL, "texts": [text] }))
        .send()
        .await?
        .json()
        .await?;
    Ok(serde_json::from_value(body["embeddings"][0].clone())?)
}

async fn link_row(pool: &PgPool, owner: &str, file_id: &str, name: &str) -> anyhow::Result<()> {
    // The row shape import_quewd writes: source quewd, id file:<legacy id>,
    // filed under the user.
    #[allow(clippy::disallowed_methods)]
    sqlx::query(
        "INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, metadata, stored_for_id, stored_for_auth_entity) \
         VALUES ($1, $2, 'quewd', $3, $4, 'user')",
    )
    .bind(uuid::Uuid::now_v7())
    .bind(format!("file:{file_id}"))
    .bind(serde_json::json!({ "name": name, "mime": "video/mp4", "type": "video", "size": 1234567 }))
    .bind(owner)
    .execute(pool)
    .await?;
    Ok(())
}

fn segment(file_id: &str, owner: &str, start: u64, embedding: Vec<f32>) -> MediaSegmentDoc {
    MediaSegmentDoc {
        id: format!("{file_id}:{MODEL}:h:{start}"),
        document_id: file_id.into(),
        entity_kind: MediaKind::QuewdFile,
        owner_id: owner.into(),
        model_id: MODEL.into(),
        content_hash: "h".into(),
        segment_start_ms: start,
        segment_end_ms: start + 4000,
        embedding,
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn imported_files_reach_only_their_owner_and_not_after_the_link_goes(
    pool: PgPool,
) -> anyhow::Result<()> {
    #[allow(clippy::disallowed_methods)]
    let url = std::env::var("SEARCH_TEST_OPENSEARCH_URL")?;
    let index = std::sync::Arc::new(opensearch_client::OpensearchClient::new(
        url,
        String::new(),
        String::new(),
    )?);
    let config = crate::media_search::MediaSearchConfig::from_env()
        .ok_or_else(|| anyhow::anyhow!("MEDIA_* are not set"))?;
    index.create_media_index(&config.index, config.dim).await?;
    index.verify_media_index(&config.index, config.dim).await?;

    // A's video has a frame that is exactly "a dog" at 12 s; B's has a frame
    // that is a little nearer to nothing, plus one that is also close.
    let dog = encode("a dog").await?;
    let car = encode("a red car").await?;
    link_row(&pool, A, "cmfileOfA", "dog-walk.mp4").await?;
    link_row(&pool, B, "cmfileOfB", "road-trip.mp4").await?;
    index
        .bulk_upsert_media_segments(
            &config.index,
            &[
                segment("cmfileOfA", A, 12000, dog.clone()),
                segment("cmfileOfA", A, 0, car.clone()),
                segment("cmfileOfB", B, 8000, car.clone()),
            ],
        )
        .await?;
    index.refresh_media_index(&config.index).await?;

    let ctx = state(pool.clone(), index.clone());

    // The owner finds the file, with the matching time.
    let a = media_search(&ctx, A, "a dog").await?;
    println!("A searches 'a dog': {a}");
    let files = a["quewdFiles"].as_array().unwrap();
    assert_eq!(files[0]["fileId"], "cmfileOfA");
    assert_eq!(files[0]["name"], "dog-walk.mp4");
    assert_eq!(files[0]["size"], 1234567);
    assert_eq!(files[0]["segments"][0]["startMs"], 12000);

    // B asks the same: A's file is the nearest match of all and B never sees it.
    let b = media_search(&ctx, B, "a dog").await?;
    println!("B searches 'a dog': {b}");
    let ids: Vec<&str> = b["quewdFiles"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["fileId"].as_str().unwrap())
        .collect();
    assert!(!ids.contains(&"cmfileOfA"), "{b}");

    // A user with no files gets nothing.
    let c = media_search(&ctx, "macro|c@media.example", "a dog").await?;
    assert!(c["quewdFiles"].as_array().unwrap().is_empty(), "{c}");

    // The link row goes: nobody finds the file, though its segments are still indexed.
    #[allow(clippy::disallowed_methods)]
    sqlx::query("DELETE FROM foreign_entity WHERE foreign_entity_id = 'file:cmfileOfA'")
        .execute(&pool)
        .await?;
    let a = media_search(&ctx, A, "a dog").await?;
    println!("A after the link row is deleted: {a}");
    assert!(
        a["quewdFiles"]
            .as_array()
            .unwrap()
            .iter()
            .all(|f| f["fileId"] != "cmfileOfA"),
        "{a}"
    );

    // The same link row, but filed under B: A still cannot open it.
    link_row(&pool, B, "cmfileOfA", "stolen.mp4").await?;
    let a = media_search(&ctx, A, "a dog").await?;
    assert!(
        a["quewdFiles"]
            .as_array()
            .unwrap()
            .iter()
            .all(|f| f["fileId"] != "cmfileOfA"),
        "{a}"
    );

    index.delete_media_index(&config.index).await?;
    Ok(())
}
