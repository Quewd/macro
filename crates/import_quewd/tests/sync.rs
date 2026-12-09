use async_trait::async_trait;
use import_quewd::*;
use serde_json::{json, Value};
use std::sync::Mutex;
use uuid::Uuid;

struct Fixtures {
    calls: Mutex<Vec<String>>,
}

fn fx(name: &str) -> Value {
    let p = format!("{}/fixtures/{name}.json", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
}

#[async_trait]
impl QuewdSource for Fixtures {
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        self.calls.lock().unwrap().push(tool.to_owned());
        Ok(match tool {
            "list_brands" => fx("list_brands"),
            "list_projects" => json!([{"id":"p-1","brandId":args["brandId"],"name":"Board"}]),
            // top level only; nested folders answer empty so the walk ends
            "list_library_folders" if args["parent_path"] == "" => fx("list_library_folders"),
            "list_library_folders" => json!({"folders": []}),
            "list_library_files" if args["folderId"] == "cmw5nvevi000009jq113a2iw6" => fx("list_library_files"),
            "list_library_files" => json!({"files": []}),
            "list_tasks" => fx("list_tasks"),
            _ => return Err(SourceError::Other),
        })
    }
}

fn reader() -> QuewdReader<ReadOnlySource<Fixtures>> {
    QuewdReader::new(ReadOnlySource(Fixtures { calls: Mutex::new(vec![]) }))
}

#[tokio::test]
async fn second_sync_creates_zero_new_rows() {
    let (r, store, owner) = (reader(), MemoryLinkStore::default(), Uuid::from_u128(7));
    let first = sync_once(&r, &store, &owner).await.unwrap();
    assert!(first.created > 0);
    let count = store.0.lock().unwrap().len();
    let second = sync_once(&r, &store, &owner).await.unwrap();
    assert_eq!(second.created, 0, "{second:?}");
    assert_eq!(second.updated, 0);
    assert_eq!(second.removed, 0);
    assert_eq!(store.0.lock().unwrap().len(), count);
}

#[tokio::test]
async fn items_map_to_expected_rows() {
    let (r, store, owner) = (reader(), MemoryLinkStore::default(), Uuid::from_u128(7));
    sync_once(&r, &store, &owner).await.unwrap();
    let rows = store.0.lock().unwrap();
    let kinds = |k: &str| rows.values().filter(|r| r.foreign_id.starts_with(k)).count();
    assert_eq!(kinds("brand:"), 3);
    assert_eq!(kinds("folder:"), 3);
    assert_eq!(kinds("file:"), 2);
    assert_eq!(kinds("task:"), 3);
    assert!(rows.values().all(|r| r.source == "quewd"));
    let f = rows.values().find(|r| r.foreign_id == "file:file_a1").unwrap();
    assert_eq!(f.metadata["linked"], true);
    assert_eq!(f.metadata["size"], 734003200u64);
}

#[tokio::test]
async fn vanished_item_drops_its_link_row_only() {
    let (r, store, owner) = (reader(), MemoryLinkStore::default(), Uuid::from_u128(7));
    sync_once(&r, &store, &owner).await.unwrap();
    let ghost = link_id(&owner, "task", "gone");
    store.upsert(LinkRow { id: ghost, source: "quewd".into(), foreign_id: "task:gone".into(), owner, metadata: json!({}) }).await.unwrap();
    let rep = sync_once(&r, &store, &owner).await.unwrap();
    assert_eq!(rep.removed, 1);
    assert!(!store.0.lock().unwrap().contains_key(&ghost));
}

#[tokio::test]
async fn failed_read_deletes_nothing() {
    struct Down;
    #[async_trait]
    impl QuewdSource for Down {
        async fn call(&self, _: &str, _: Value) -> Result<Value, SourceError> { Err(SourceError::RateLimited) }
    }
    let (store, owner) = (MemoryLinkStore::default(), Uuid::from_u128(7));
    sync_once(&reader(), &store, &owner).await.unwrap();
    let n = store.0.lock().unwrap().len();
    assert!(sync_once(&QuewdReader::new(ReadOnlySource(Down)), &store, &owner).await.is_err());
    assert_eq!(store.0.lock().unwrap().len(), n);
}

#[tokio::test]
async fn no_write_tool_can_pass_the_guard() {
    let src = ReadOnlySource(Fixtures { calls: Mutex::new(vec![]) });
    for t in ["update_task", "update_task_status", "add_task_comment", "create_task", "move_library_files",
              "begin_library_upload", "create_library_folder", "stack_library_file", "start_order", "generate_video"] {
        assert!(matches!(src.call(t, json!({})).await, Err(SourceError::NotReadOnly(_))), "{t}");
    }
    assert!(!READ_TOOLS.iter().any(|t| t.starts_with("update") || t.starts_with("create") || t.starts_with("add_") || t.starts_with("move")));
}

#[tokio::test]
async fn write_back_is_off_by_default() {
    let wb = WriteBack::new(Fixtures { calls: Mutex::new(vec![]) });
    assert!(!wb.enabled);
    assert!(matches!(wb.write("update_task", json!({})).await, Err(SourceError::WriteBackOff)));
}
