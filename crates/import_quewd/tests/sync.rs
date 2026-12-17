use async_trait::async_trait;
use import_quewd::*;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

const OWNER: &str = "macro|owner@example.com";
const FOLDER: &str = "cmw5nvevi000009jq113a2iw6";

/// A custom answer for a tool call (tool, args).
type Answer = Arc<dyn Fn(&str, &Value) -> Option<Value> + Send + Sync>;

#[derive(Clone, Default)]
struct Fixtures {
    calls: Arc<Mutex<Vec<String>>>,
    brands: Option<Value>,
    folders: Option<Value>,
    files: Option<Value>,
    fail: bool,
    /// Answers first when set (tool, args); `None` falls through to the fixtures.
    custom: Option<Answer>,
}

fn fx(name: &str) -> Value {
    let p = format!("{}/fixtures/{name}.json", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
}

#[async_trait]
impl QuewdSource for Fixtures {
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        self.calls.lock().unwrap().push(tool.to_owned());
        if self.fail {
            return Err(SourceError::RateLimited);
        }
        if let Some(v) = self.custom.as_ref().and_then(|c| c(tool, &args)) {
            return Ok(v);
        }
        Ok(match tool {
            "list_brands" => self.brands.clone().unwrap_or_else(|| fx("list_brands")),
            "list_projects" => {
                json!([{"id":"p-1","brandId":"cmwb4nqpt000009jqp8b7p63y","name":"Shipforce November"}])
            }
            "list_library_folders" => {
                let mut v = self
                    .folders
                    .clone()
                    .unwrap_or_else(|| fx("list_library_folders"));
                for f in v["folders"].as_array_mut().into_iter().flatten() {
                    f.as_object_mut()
                        .unwrap()
                        .entry("parentId")
                        .or_insert(Value::Null);
                }
                v
            }
            "list_library_files" => self
                .files
                .clone()
                .unwrap_or_else(|| fx("list_library_files")),
            "list_tasks" => fx("list_tasks"),
            _ => return Err(SourceError::Other),
        })
    }
}

fn reader(f: Fixtures) -> QuewdReader<Fixtures> {
    QuewdReader::new(f).with_retry_wait(std::time::Duration::ZERO)
}
fn n(store: &MemoryLinkStore) -> usize {
    store.0.lock().unwrap().len()
}

#[tokio::test]
async fn second_sync_creates_zero_new_rows() {
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    let first = sync_once(&r, &store, OWNER).await.unwrap();
    assert!(first.created > 0);
    let count = n(&store);
    let second = sync_once(&r, &store, OWNER).await.unwrap();
    assert_eq!(
        (second.created, second.updated, second.removed),
        (0, 0, 0),
        "{second:?}"
    );
    assert_eq!(n(&store), count);
}

#[tokio::test]
async fn items_map_to_expected_rows() {
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once(&r, &store, OWNER).await.unwrap();
    let rows = store.0.lock().unwrap();
    let kinds = |k: &str| {
        rows.values()
            .filter(|r| r.foreign_id.starts_with(k))
            .count()
    };
    assert_eq!(
        (
            kinds("brand:"),
            kinds("project:"),
            kinds("folder:"),
            kinds("file:"),
            kinds("task:")
        ),
        (3, 1, 3, 2, 3)
    );
    assert!(
        rows.values()
            .all(|r| r.source == "quewd" && r.owner == OWNER)
    );
    let f = rows
        .values()
        .find(|r| r.foreign_id == "file:cmx85scdr00ie14adjc54lg6g")
        .unwrap();
    assert_eq!(
        (
            &f.metadata["linked"],
            &f.metadata["type"],
            &f.metadata["size"]
        ),
        (&json!(true), &json!("video"), &json!(72694866u64))
    );
}

#[tokio::test]
async fn only_read_tools_are_ever_called() {
    let f = Fixtures::default();
    let log = f.calls.clone();
    sync_once(&reader(f), &MemoryLinkStore::default(), OWNER)
        .await
        .unwrap();
    let calls = log.lock().unwrap();
    assert!(!calls.is_empty());
    for c in calls.iter() {
        assert!(READ_TOOLS.contains(&c.as_str()), "called {c}");
    }
    for want in [
        "list_brands",
        "list_projects",
        "list_library_folders",
        "list_library_files",
        "list_tasks",
    ] {
        assert!(calls.iter().any(|c| c == want), "never called {want}");
    }
    // one projects call, not one per brand
    assert_eq!(calls.iter().filter(|c| *c == "list_projects").count(), 1);
}

#[tokio::test]
async fn vanished_item_drops_its_link_row_only() {
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once(&r, &store, OWNER).await.unwrap();
    let ghost = link_id(OWNER, "task", "gone");
    store
        .apply(
            OWNER,
            vec![LinkRow {
                id: ghost,
                source: "quewd".into(),
                foreign_id: "task:gone".into(),
                owner: OWNER.into(),
                metadata: json!({}),
            }],
            vec![],
        )
        .await
        .unwrap();
    let rep = sync_once(&r, &store, OWNER).await.unwrap();
    assert_eq!(rep.removed, 1);
    assert!(!store.0.lock().unwrap().contains_key(&ghost));
}

#[tokio::test]
async fn failed_read_deletes_nothing() {
    let store = MemoryLinkStore::default();
    sync_once(&reader(Fixtures::default()), &store, OWNER)
        .await
        .unwrap();
    let count = n(&store);
    let down = Fixtures {
        fail: true,
        ..Default::default()
    };
    assert!(sync_once(&reader(down), &store, OWNER).await.is_err());
    assert_eq!(n(&store), count);
}

#[tokio::test]
async fn unexpected_answer_shape_aborts_and_deletes_nothing() {
    let store = MemoryLinkStore::default();
    sync_once(&reader(Fixtures::default()), &store, OWNER)
        .await
        .unwrap();
    let count = n(&store);
    for brands in [
        json!({"error": "oops"}),
        json!("nope"),
        json!([{"no_id": 1}]),
        json!(null),
    ] {
        let odd = Fixtures {
            brands: Some(brands),
            ..Default::default()
        };
        assert!(sync_once(&reader(odd), &store, OWNER).await.is_err());
        assert_eq!(n(&store), count, "rows were deleted");
    }
}

#[tokio::test]
async fn empty_listing_cannot_wipe_the_link_table() {
    let store = MemoryLinkStore::default();
    sync_once(&reader(Fixtures::default()), &store, OWNER)
        .await
        .unwrap();
    let count = n(&store);
    let none = json!({"items": [], "totalCount": 0, "offset": 0, "nextOffset": null});
    let empty = Fixtures {
        brands: Some(json!([])),
        folders: Some(json!({"folders": []})),
        files: Some(none),
        ..Default::default()
    };
    // tasks still answer, but brands, folders and files all vanish at once
    let err = sync_once(&reader(empty), &store, OWNER).await.unwrap_err();
    assert!(matches!(err, SyncError::MassDelete { .. }), "{err:?}");
    assert_eq!(n(&store), count);
}

#[tokio::test]
async fn missing_file_count_still_lists_files() {
    let store = MemoryLinkStore::default();
    let folders = json!({"folders": [{"name":"A","folderId":FOLDER,"path":"A"}]});
    let f = Fixtures {
        brands: Some(json!([])),
        folders: Some(folders),
        ..Default::default()
    };
    sync_once(&reader(f), &store, OWNER).await.unwrap();
    assert!(
        store
            .0
            .lock()
            .unwrap()
            .values()
            .any(|r| r.foreign_id.starts_with("file:"))
    );
}

#[tokio::test]
async fn two_users_never_share_a_row_id() {
    let store = MemoryLinkStore::default();
    let r = reader(Fixtures::default());
    sync_once(&r, &store, "macro|a@example.com").await.unwrap();
    let one = n(&store);
    sync_once(&r, &store, "macro|b@example.com").await.unwrap();
    assert_eq!(n(&store), one * 2);
    assert_ne!(
        link_id("macro|a@example.com", "task", "t"),
        link_id("macro|b@example.com", "task", "t")
    );
}

// ---- write-back: a setting, off by default, allowlisted ----

fn writer(on: bool) -> (WriteBack<Fixtures>, Arc<Mutex<Vec<String>>>) {
    let f = Fixtures::default();
    let log = f.calls.clone();
    (
        WriteBack::new(
            f,
            if on {
                WriteBackSetting::on()
            } else {
                WriteBackSetting::off()
            },
        ),
        log,
    )
}

#[tokio::test]
async fn write_back_is_off_by_default_and_reaches_nothing() {
    assert!(!WriteBackSetting::default().is_on());
    let (wb, log) = writer(false);
    for t in WRITE_TOOLS {
        assert!(
            matches!(
                wb.write(t, json!({"new_version_of": "x"})).await,
                Err(SourceError::WriteBackOff)
            ),
            "{t}"
        );
    }
    assert!(log.lock().unwrap().is_empty());
}

#[tokio::test]
async fn write_back_on_allows_only_the_allowlist() {
    let (wb, log) = writer(true);
    for t in [
        "update_task",
        "update_task_status",
        "add_task_comment",
        "move_library_files",
        "finish_library_upload",
    ] {
        wb.write(t, json!({})).await.unwrap_err_or_ok(t);
    }
    for t in [
        "start_order",
        "start_orders",
        "generate_video",
        "generate_image",
        "generate_audio",
        "start_short",
        "start_studio_edit",
        "start_dejavu",
        "start_effect",
        "start_translate",
        "message_seller",
        "send_chat_message",
        "create_task",
        "create_booking_link",
        "draft_email",
    ] {
        assert!(
            matches!(
                wb.write(t, json!({})).await,
                Err(SourceError::NotAllowed(_))
            ),
            "{t}"
        );
    }
    let calls = log.lock().unwrap();
    assert!(
        calls.iter().all(|c| WRITE_TOOLS.contains(&c.as_str())),
        "{calls:?}"
    );
}

#[tokio::test]
async fn uploads_may_only_add_a_new_version() {
    let (wb, log) = writer(true);
    assert!(matches!(
        wb.write("begin_library_upload", json!({"name": "x.mp4"}))
            .await,
        Err(SourceError::NotAllowed(_))
    ));
    assert!(log.lock().unwrap().is_empty());
    let _ = wb
        .write("begin_library_upload", json!({"new_version_of": "file1"}))
        .await;
    assert_eq!(log.lock().unwrap().len(), 1);
}

trait Reached {
    fn unwrap_err_or_ok(self, t: &str);
}
impl Reached for Result<Value, SourceError> {
    // the fixture double answers Other for tools it does not know; what matters is the guard let it through
    fn unwrap_err_or_ok(self, t: &str) {
        assert!(
            !matches!(
                self,
                Err(SourceError::NotAllowed(_)) | Err(SourceError::WriteBackOff)
            ),
            "{t} was blocked"
        );
    }
}

/// MUST NOT BREAK: nothing is ever written to quewd.com by reading.
#[tokio::test]
async fn read_tools_contain_no_write_tool() {
    for t in READ_TOOLS {
        assert!(
            t.starts_with("list_") || t.starts_with("get_"),
            "{t} is not a read tool"
        );
        assert!(!WRITE_TOOLS.contains(t), "{t} is a write tool");
    }
    // a write tool through the reader's own source is refused
    for t in [
        "update_task",
        "start_order",
        "generate_video",
        "move_library_files",
        "add_task_comment",
    ] {
        let f = Fixtures::default();
        let log = f.calls.clone();
        let r = reader(f);
        assert!(
            matches!(
                r.call_guarded(t, json!({})).await,
                Err(SourceError::NotAllowed(_))
            ),
            "{t}"
        );
        assert!(log.lock().unwrap().is_empty(), "{t} reached quewd");
    }
}

// ---- brands -> CRM companies ----

struct FakeCrm {
    team: Uuid,
    made: Mutex<std::collections::BTreeSet<Uuid>>,
    calls: Mutex<usize>,
}
#[async_trait]
impl BrandCompanies for FakeCrm {
    async fn ensure(&self, b: &Brand) -> Result<Option<Uuid>, StoreError> {
        let id = company_id(&self.team, &b.id);
        *self.calls.lock().unwrap() += 1;
        self.made.lock().unwrap().insert(id); // a set: replay cannot make a second company
        Ok(Some(id))
    }
}

#[tokio::test]
async fn each_brand_gets_one_company_and_reruns_add_none() {
    let crm = FakeCrm {
        team: Uuid::from_u128(5),
        made: Default::default(),
        calls: Default::default(),
    };
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once_with(&r, &store, OWNER, &crm).await.unwrap();
    assert_eq!(crm.made.lock().unwrap().len(), 3);
    let again = sync_once_with(&r, &store, OWNER, &crm).await.unwrap();
    assert_eq!((again.created, again.updated), (0, 0));
    assert_eq!(crm.made.lock().unwrap().len(), 3);
    let rows = store.0.lock().unwrap();
    let b = rows
        .values()
        .find(|r| r.foreign_id == "brand:cmwb4nqpt000009jqp8b7p63y")
        .unwrap();
    assert_eq!(
        b.metadata["companyId"],
        json!(company_id(&Uuid::from_u128(5), "cmwb4nqpt000009jqp8b7p63y"))
    );
}

#[tokio::test]
async fn company_ids_differ_by_team_and_brand() {
    let (a, b) = (Uuid::from_u128(1), Uuid::from_u128(2));
    assert_ne!(company_id(&a, "x"), company_id(&b, "x"));
    assert_ne!(company_id(&a, "x"), company_id(&a, "y"));
    assert_eq!(company_id(&a, "x"), company_id(&a, "x"));
}

// ---- tasks -> Quew tasks ----

struct FakeQuew {
    team: Uuid,
    made: Mutex<std::collections::BTreeMap<Uuid, (String, Option<Uuid>)>>,
}
#[async_trait]
impl QuewTasks for FakeQuew {
    async fn ensure(
        &self,
        t: &QuewdTask,
        company: Option<Uuid>,
    ) -> Result<Option<Uuid>, StoreError> {
        let id = task_id(&self.team, &t.id);
        // a map keyed by the deterministic id: replay overwrites, never duplicates
        self.made
            .lock()
            .unwrap()
            .insert(id, (t.title.clone(), company));
        Ok(Some(id))
    }
}

#[tokio::test]
async fn each_task_gets_one_quew_task_and_reruns_add_none() {
    let team = Uuid::from_u128(5);
    let crm = FakeCrm {
        team,
        made: Default::default(),
        calls: Default::default(),
    };
    let quew = FakeQuew {
        team,
        made: Default::default(),
    };
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once_full(&r, &store, OWNER, &crm, &quew)
        .await
        .unwrap();
    assert_eq!(quew.made.lock().unwrap().len(), 3);
    let again = sync_once_full(&r, &store, OWNER, &crm, &quew)
        .await
        .unwrap();
    assert_eq!((again.created, again.updated), (0, 0));
    assert_eq!(quew.made.lock().unwrap().len(), 3);
    let rows = store.0.lock().unwrap();
    let t = rows
        .values()
        .find(|r| r.foreign_id.starts_with("task:"))
        .unwrap();
    let want = task_id(&team, t.foreign_id.trim_start_matches("task:"));
    assert_eq!(t.metadata["quewTaskId"], json!(want));
}

#[tokio::test]
async fn a_task_is_filed_under_its_brands_company() {
    let team = Uuid::from_u128(5);
    let crm = FakeCrm {
        team,
        made: Default::default(),
        calls: Default::default(),
    };
    let quew = FakeQuew {
        team,
        made: Default::default(),
    };
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once_full(&r, &store, OWNER, &crm, &quew)
        .await
        .unwrap();
    let rows = store.0.lock().unwrap();
    let branded: Vec<_> = rows
        .values()
        .filter(|r| r.foreign_id.starts_with("task:") && r.metadata["brandId"].is_string())
        .collect();
    assert!(!branded.is_empty());
    for t in branded {
        let brand = t.metadata["brandId"].as_str().unwrap();
        assert_eq!(t.metadata["companyId"], json!(company_id(&team, brand)));
    }
}

#[tokio::test]
async fn task_ids_differ_by_team_and_task() {
    let (a, b) = (Uuid::from_u128(1), Uuid::from_u128(2));
    assert_ne!(task_id(&a, "x"), task_id(&b, "x"));
    assert_ne!(task_id(&a, "x"), task_id(&a, "y"));
    assert_ne!(task_id(&a, "x"), company_id(&a, "x"));
}

#[tokio::test]
async fn without_a_quew_team_tasks_are_linked_only() {
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once(&r, &store, OWNER).await.unwrap();
    let rows = store.0.lock().unwrap();
    assert!(
        rows.values()
            .filter(|r| r.foreign_id.starts_with("task:"))
            .all(|r| r.metadata["quewTaskId"].is_null())
    );
}

// ---- full Library: every folder and every file, page by page ----

fn custom(f: impl Fn(&str, &Value) -> Option<Value> + Send + Sync + 'static) -> Fixtures {
    Fixtures {
        brands: Some(json!([])),
        custom: Some(Arc::new(f)),
        ..Default::default()
    }
}

fn file(i: usize, folder: Option<&str>) -> Value {
    json!({"id": format!("file-{i}"), "name": format!("f{i:05}.mp4"), "mime": "video/mp4", "size": 10,
        "libraryParent": folder.map(|id| json!({"kind": "folder", "id": id}))})
}

/// `total` files served the way quewd.com pages: at most 200 per answer, with nextOffset.
fn pages(total: usize, args: &Value) -> Value {
    let limit = args["limit"].as_u64().expect("a page size is always sent") as usize;
    assert!(limit <= 200);
    let start = args["offset"].as_u64().unwrap_or(0) as usize;
    let end = (start + limit).min(total);
    let items: Vec<Value> = (start..end)
        .map(|i| file(i, if i % 3 == 0 { None } else { Some("c") }))
        .collect();
    json!({"items": items, "totalCount": total, "offset": start, "nextOffset": if end < total { json!(end) } else { Value::Null }})
}

fn one_folder() -> Value {
    json!({"parentPath": null, "folders": [{"name": "Clients", "folderId": "c", "path": "Clients", "fileCount": 1, "parentId": null}]})
}

fn kinds(store: &MemoryLinkStore, kind: &str) -> usize {
    store
        .0
        .lock()
        .unwrap()
        .values()
        .filter(|r| r.foreign_id.starts_with(&format!("{kind}:")))
        .count()
}

#[tokio::test]
async fn every_file_is_read_page_by_page_to_the_last_one_root_files_included() {
    let f = custom(|tool, args| match tool {
        "list_library_folders" => Some(one_folder()),
        "list_library_files" => Some(pages(74_300, args)),
        _ => None,
    });
    let store = MemoryLinkStore::default();
    sync_once(&reader(f), &store, OWNER).await.unwrap();
    assert_eq!(kinds(&store, "file"), 74_300);
    let at_root = store
        .0
        .lock()
        .unwrap()
        .values()
        .filter(|r| r.foreign_id.starts_with("file:") && r.metadata["folderId"].is_null())
        .count();
    assert_eq!(at_root, 24_767, "files in no folder are linked too");
}

#[tokio::test]
async fn more_than_200_folders_and_same_named_folders_all_come_back_by_id() {
    let f = custom(|tool, args| match tool {
        "list_library_folders" => {
            assert_eq!(args["recursive"], true, "the whole tree in one call");
            let mut folders: Vec<Value> = (0..250)
                .map(|i| json!({"name": "Untitled short", "folderId": format!("top-{i}"), "path": "Untitled short", "fileCount": 0, "parentId": null}))
                .collect();
            folders.extend((0..250).map(|i| json!({"name": "Cuts", "folderId": format!("child-{i}"), "path": "Untitled short/Cuts", "fileCount": 0, "parentId": format!("top-{i}")})));
            Some(json!({"parentPath": null, "folders": folders}))
        }
        "list_library_files" => Some(pages(0, args)),
        _ => None,
    });
    let store = MemoryLinkStore::default();
    sync_once(&reader(f), &store, OWNER).await.unwrap();
    assert_eq!(kinds(&store, "folder"), 500);
}

async fn fails_incomplete(f: Fixtures) {
    let store = MemoryLinkStore::default();
    let err = sync_once(&reader(f), &store, OWNER).await.unwrap_err();
    assert!(
        matches!(err, SyncError::Source(SourceError::Incomplete)),
        "{err:?}"
    );
    assert_eq!(n(&store), 0, "nothing is written");
}

#[tokio::test]
async fn a_listing_cut_at_200_without_paging_fails_loud_and_writes_nothing() {
    // Today's quewd.com: ignores limit/offset, answers the first 200 of 500, no nextOffset.
    fails_incomplete(custom(|tool, _| match tool {
        "list_library_folders" => Some(one_folder()),
        "list_library_files" => Some(json!({"items": (0..200).map(|i| file(i, None)).collect::<Vec<_>>(), "totalCount": 500})),
        _ => None,
    }))
    .await;
}

#[tokio::test]
async fn a_folder_listing_that_cannot_walk_the_tree_fails_loud() {
    // Today's quewd.com ignores `recursive` and answers the top level without parentId.
    fails_incomplete(custom(|tool, args| match tool {
        "list_library_folders" => Some(json!({"parentPath": null, "folders": [{"name": "A", "folderId": "a", "path": "A", "fileCount": 0}]})),
        "list_library_files" => Some(pages(0, args)),
        _ => None,
    }))
    .await;
}

#[tokio::test]
async fn a_file_added_between_pages_cannot_hide_another_file() {
    // Page 2 repeats the last file of page 1 (an insert shifted the pages): one file would be skipped.
    fails_incomplete(custom(|tool, args| match tool {
        "list_library_folders" => Some(one_folder()),
        "list_library_files" => {
            let mut v = pages(300, args);
            if args["offset"] == 200 {
                v["items"].as_array_mut().unwrap()[0] = file(199, None);
            }
            Some(v)
        }
        _ => None,
    }))
    .await;
}

#[tokio::test]
async fn a_total_that_moves_between_pages_fails_loud() {
    fails_incomplete(custom(|tool, args| match tool {
        "list_library_folders" => Some(one_folder()),
        "list_library_files" => {
            let mut v = pages(300, args);
            if args["offset"] == 200 {
                v["totalCount"] = json!(299);
            }
            Some(v)
        }
        _ => None,
    }))
    .await;
}

#[tokio::test]
async fn rate_limited_calls_wait_and_retry_instead_of_failing_the_sync() {
    let hits = Arc::new(Mutex::new(0usize));
    let h = hits.clone();
    let base = custom(|tool, args| match tool {
        "list_library_folders" => Some(one_folder()),
        "list_library_files" => Some(pages(450, args)),
        _ => None,
    });
    struct Limited {
        inner: Fixtures,
        hits: Arc<Mutex<usize>>,
    }
    #[async_trait]
    impl QuewdSource for Limited {
        async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
            let n = {
                let mut n = self.hits.lock().unwrap();
                *n += 1;
                *n
            };
            // every third call is refused once
            if n % 3 == 0 {
                return Err(SourceError::RateLimited);
            }
            self.inner.call(tool, args).await
        }
    }
    let r = QuewdReader::new(Limited {
        inner: base,
        hits: h,
    })
    .with_retry_wait(std::time::Duration::ZERO);
    let store = MemoryLinkStore::default();
    sync_once(&r, &store, OWNER).await.unwrap();
    assert_eq!(kinds(&store, "file"), 450);
    assert!(*hits.lock().unwrap() > 5);
}

/// The person's own edits sit under `local`; a sync rewrites quewd.com's
/// values around them and never drops them.
#[tokio::test]
async fn a_sync_keeps_the_persons_own_edits() {
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once(&r, &store, OWNER).await.unwrap();
    let file = store
        .0
        .lock()
        .unwrap()
        .values()
        .find(|row| row.foreign_id.starts_with("file:"))
        .unwrap()
        .id;
    store.0.lock().unwrap().get_mut(&file).unwrap().metadata["local"] =
        json!({"name": "Renamed.mp4"});
    let again = sync_once(&r, &store, OWNER).await.unwrap();
    assert_eq!(again.updated, 0, "an edit alone is not a change upstream");
    let row = store.0.lock().unwrap()[&file].clone();
    assert_eq!(row.metadata["local"]["name"], "Renamed.mp4");
    assert_eq!(
        import_quewd::ids::effective(&row.metadata)["name"],
        "Renamed.mp4"
    );
}

/// Folders made in the app are not on quewd.com: a sync never drops them,
/// and they do not count when a listing is judged too short.
#[tokio::test]
async fn a_sync_never_drops_folders_made_in_the_app() {
    let (r, store) = (reader(Fixtures::default()), MemoryLinkStore::default());
    sync_once(&r, &store, OWNER).await.unwrap();
    let mut made = Vec::new();
    for i in 0..50 {
        let quewd_id = format!("app-{i}");
        let row = LinkRow {
            id: link_id(OWNER, "folder", &quewd_id),
            source: "quewd".into(),
            foreign_id: format!("folder:{quewd_id}"),
            owner: OWNER.into(),
            metadata: json!({"name": format!("New {i}"), "path": format!("New {i}"), "fileCount": 0}),
        };
        made.push(row.id);
        store.0.lock().unwrap().insert(row.id, row);
    }
    let report = sync_once(&r, &store, OWNER).await.unwrap();
    assert_eq!(report.removed, 0);
    let rows = store.0.lock().unwrap();
    assert!(made.iter().all(|id| rows.contains_key(id)));
}
