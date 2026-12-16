//! Memory research can't reach mail or calendars, whatever the model asks.
use std::sync::Mutex;

use quewd_db_migrator::MACRO_DB_MIGRATIONS;
use quewd_user_id::user_id::MacroUserIdStr;
use sqlx::types::Uuid;

use super::*;

/// Records each call and answers with a fixed result.
struct Inner {
    calls: Mutex<Vec<(String, Value)>>,
    answer: Value,
}

impl ToolSet<()> for Inner {
    fn dispatch_tool_call<'a>(
        &'a self,
        _: (),
        _: RequestContext,
        tool_name: &'a str,
        json: &'a Value,
    ) -> ToolCallFuture<'a> {
        self.calls
            .lock()
            .unwrap()
            .push((tool_name.to_owned(), json.clone()));
        let answer = self.answer.clone();
        Box::pin(async move { Ok(Ok(answer)) })
    }

    fn request_schemas(&self) -> Option<Vec<RequestSchema>> {
        None
    }
}

/// Says the document `SAVED` came from mail.
struct SavedFromMail;

const SAVED: &str = "0196a000-0000-7000-8000-00000000000a";
const WRITTEN: &str = "0196a000-0000-7000-8000-00000000000b";

#[async_trait::async_trait]
impl MailFiles for SavedFromMail {
    async fn from_mail(&self, ids: &[String]) -> anyhow::Result<HashSet<String>> {
        Ok(ids.iter().filter(|id| *id == SAVED).cloned().collect())
    }
}

/// An attachment lookup that is down.
struct Unavailable;

#[async_trait::async_trait]
impl MailFiles for Unavailable {
    async fn from_mail(&self, _: &[String]) -> anyhow::Result<HashSet<String>> {
        anyhow::bail!("database unavailable")
    }
}

fn caller() -> RequestContext {
    RequestContext::new(MacroUserIdStr::try_from("macro|ada@example.com".to_owned()).unwrap())
}

async fn call<M: MailFiles>(
    mail_files: M,
    answer: Value,
    tool: &str,
    args: Value,
) -> (ToolResult<Value>, Vec<(String, Value)>) {
    let tools = TeamReadable {
        tools: Inner {
            calls: Mutex::default(),
            answer,
        },
        mail_files,
    };
    let result = tools
        .dispatch_tool_call((), caller(), tool, &args)
        .await
        .unwrap();
    let calls = tools.tools.calls.into_inner().unwrap();
    (result, calls)
}

#[tokio::test]
async fn browsing_everything_asks_only_for_shared_work() {
    let (result, calls) = call(
        SavedFromMail,
        json!({"items": []}),
        "ListEntities",
        json!({}),
    )
    .await;
    result.unwrap();
    assert_eq!(
        calls[0].1["includeTypes"],
        json!(["document", "project", "channel", "channel_thread"])
    );
    for tool in ["NameSearch", "ContentSearch"] {
        let (result, calls) = call(
            SavedFromMail,
            json!({"results": []}),
            tool,
            json!({"entityTypes": []}),
        )
        .await;
        result.unwrap();
        assert_eq!(
            calls[0].1["entityTypes"],
            json!(["documents", "projects", "channels"]),
            "{tool}"
        );
    }
}

#[tokio::test]
async fn asking_for_mail_calendar_calls_or_sessions_is_refused() {
    for kind in [
        "email",
        "calendar_event",
        "call",
        "agent_session",
        "foreign_entity",
    ] {
        let (result, calls) = call(
            SavedFromMail,
            json!({"items": []}),
            "ListEntities",
            json!({"includeTypes": [kind]}),
        )
        .await;
        assert!(result.is_err(), "{kind}");
        assert!(calls.is_empty(), "{kind} never reaches the tool");
    }
    for kind in [
        "emails",
        "calendar_events",
        "call_records",
        "agent_sessions",
    ] {
        let (result, calls) = call(
            SavedFromMail,
            json!({"results": []}),
            "ContentSearch",
            json!({"entityTypes": [kind]}),
        )
        .await;
        assert!(result.is_err(), "{kind}");
        assert!(calls.is_empty(), "{kind} never reaches the tool");
    }
}

#[tokio::test]
async fn a_mixed_request_keeps_only_the_allowed_kinds() {
    let (_, calls) = call(
        SavedFromMail,
        json!({"items": []}),
        "ListEntities",
        json!({"includeTypes": ["email", "document"], "emailPreset": "sent", "limit": 5}),
    )
    .await;
    assert_eq!(calls[0].1["includeTypes"], json!(["document"]));
    assert_eq!(calls[0].1["limit"], 5, "other arguments are kept");
    let (_, calls) = call(
        SavedFromMail,
        json!({"results": []}),
        "ContentSearch",
        json!({
            "terms": ["launch"],
            "entityTypes": ["documents"],
            "agentSessionIds": [WRITTEN],
            "inbox": "ada@example.com",
        }),
    )
    .await;
    assert_eq!(
        calls[0].1,
        json!({"terms": ["launch"], "entityTypes": ["documents"]}),
        "naming sessions would have searched them instead"
    );
}

#[tokio::test]
async fn mail_and_calendar_results_are_dropped_even_if_a_tool_returns_them() {
    let items = json!([
        {"type": "email", "id": WRITTEN, "subject": "Offer", "snippet": "salary"},
        {"type": "calendarEvent", "id": WRITTEN, "title": "Interview"},
        {"type": "agentSession", "id": WRITTEN, "name": "Summarize my inbox"},
        {"type": "call", "id": WRITTEN},
        {"type": "somethingNew", "id": WRITTEN},
        {"type": "document", "id": SAVED, "name": "offer.pdf"},
        {"type": "document", "id": WRITTEN, "name": "Launch plan"},
        {"type": "channel", "id": WRITTEN, "name": "launch"},
    ]);
    let kept = json!([
        {"type": "document", "id": WRITTEN, "name": "Launch plan"},
        {"type": "channel", "id": WRITTEN, "name": "launch"},
    ]);
    let (result, _) = call(
        SavedFromMail,
        json!({"items": items, "summary": "8 items, one from Offer"}),
        "ListEntities",
        json!({}),
    )
    .await;
    assert_eq!(result.unwrap(), json!({"items": kept}));
    let (result, _) = call(
        SavedFromMail,
        json!({"results": items}),
        "NameSearch",
        json!({"name": "offer"}),
    )
    .await;
    assert_eq!(result.unwrap(), json!({"results": kept}));
}

#[tokio::test]
async fn a_file_saved_from_mail_cannot_be_opened() {
    for tool in ["ReadContent", "ReadMetadata"] {
        let (result, calls) = call(
            SavedFromMail,
            json!({"content": "salary"}),
            tool,
            json!({"documentId": SAVED}),
        )
        .await;
        assert!(result.is_err(), "{tool}");
        assert!(calls.is_empty(), "{tool}");
        let (result, _) = call(
            SavedFromMail,
            json!({"content": "plan"}),
            tool,
            json!({"documentId": WRITTEN}),
        )
        .await;
        assert_eq!(result.unwrap(), json!({"content": "plan"}));
    }
}

#[tokio::test]
async fn an_attachment_lookup_that_fails_reads_nothing() {
    let (result, calls) = call(
        Unavailable,
        json!({"content": "salary"}),
        "ReadContent",
        json!({"documentId": SAVED}),
    )
    .await;
    assert!(result.is_err());
    assert!(calls.is_empty());
    let (result, _) = call(
        Unavailable,
        json!({"items": [{"type": "document", "id": SAVED}]}),
        "ListEntities",
        json!({}),
    )
    .await;
    assert!(result.is_err());
}

#[tokio::test]
async fn a_tool_this_rule_does_not_know_is_refused() {
    for tool in [
        "GetThread",
        "ListInboxes",
        "ReadCallRecord",
        "GetTeamAvailability",
    ] {
        let (result, calls) = call(SavedFromMail, json!({}), tool, json!({})).await;
        assert!(result.is_err(), "{tool}");
        assert!(calls.is_empty(), "{tool}");
    }
}

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn the_database_tells_saved_attachments_from_written_documents(pool: PgPool) {
    // Only the link between a document and an attachment matters here.
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("SET LOCAL session_replication_role = replica")
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("INSERT INTO document_email (document_id, email_attachment_id) VALUES ($1, $2)")
        .bind(SAVED)
        .bind(Uuid::from_u128(1))
        .execute(&mut *tx)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let found = PgMailFiles(pool)
        .from_mail(&[SAVED.to_owned(), WRITTEN.to_owned()])
        .await
        .unwrap();
    assert_eq!(found, HashSet::from([SAVED.to_owned()]));
}

/// The instructions ask for nothing the tools refuse.
#[test]
fn the_daily_instructions_do_not_ask_for_mail() {
    let daily = include_str!("../../domain/service/prompts/daily.md");
    assert!(!daily.contains("outbound email"), "{daily}");
    assert!(daily.contains("never report mail"), "{daily}");
}
