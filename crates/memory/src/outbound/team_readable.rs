//! What memory research may read. Its reports and profiles are shown to
//! teammates, so nothing that came from someone's connected mailbox or
//! calendar may enter them. The rule is enforced here, around the tools, and
//! does not rest on the prompt or the privacy judge.
use std::collections::HashSet;

use ai_toolset::{
    RequestContext, RequestSchema, ToolCallError, ToolCallFuture, ToolResult, ToolSet,
};
use serde_json::{Value, json};
use sqlx::PgPool;

/// Tells which documents may hold what came from mail or a calendar.
#[async_trait::async_trait]
pub trait MailFiles: Send + Sync {
    /// The ids among `ids` whose document was saved from mail or written by an
    /// agent, which may have read mail or a calendar, or is a copy of one.
    async fn from_mail(&self, ids: &[String]) -> anyhow::Result<HashSet<String>>;
}

/// [`MailFiles`] from the app database: where files were saved from, and who
/// created or changed a document.
pub struct PgMailFiles(pub PgPool);

#[async_trait::async_trait]
impl MailFiles for PgMailFiles {
    #[tracing::instrument(skip_all, err)]
    async fn from_mail(&self, ids: &[String]) -> anyhow::Result<HashSet<String>> {
        let found = sqlx::query_scalar!(
            r#"
            WITH RECURSIVE line (asked, id) AS (
                SELECT asked, asked FROM unnest($1::text[]) AS asked
                UNION
                SELECT line.asked, document."branchedFromId"
                FROM line JOIN "Document" document ON document.id = line.id
                WHERE document."branchedFromId" IS NOT NULL
            )
            SELECT DISTINCT asked AS "asked!" FROM line
            WHERE EXISTS (SELECT 1 FROM document_from_mail saved WHERE saved.document_id = line.id)
               OR EXISTS (SELECT 1 FROM document_email linked WHERE linked.document_id = line.id)
               OR EXISTS (
                    SELECT 1 FROM activity_events event
                    WHERE event.entity_type = 'document' AND event.entity_id = line.id
                      AND event.action NOT IN ('opened', 'deleted')
                      AND (event.agent_correlation_id IS NOT NULL OR event.actor_id LIKE 'bot|%')
               )
            "#,
            ids,
        )
        .fetch_all(&self.0)
        .await?;
        Ok(found.into_iter().collect())
    }
}

/// Kinds `ListEntities` may return. Calls are out because their names and
/// people can come from a calendar event, and agent sessions because they can
/// quote mail the agent read.
const ENTITY_KINDS: [&str; 4] = ["document", "project", "channel", "channel_thread"];
/// The same kinds as the search tools name them.
const SEARCH_KINDS: [&str; 3] = ["documents", "projects", "channels"];
/// The `type` of each result that may be returned.
const RESULT_TYPES: [&str; 5] = [
    "document",
    "project",
    "channel",
    "channelThread",
    "channelMessage",
];
/// Added to the tools' descriptions, so the model does not spend calls on
/// requests that are refused.
const SCOPE_NOTE: &str = "In this run only documents, projects and channels can be read. \
Mail, calendars, calls, agent sessions, files saved from mail, and documents and messages \
written by agents are not available.";

/// Read tools limited to what may appear in a report teammates read.
pub struct TeamReadable<T, M> {
    /// The tools that do the reading.
    pub tools: T,
    /// Which documents came from mail.
    pub mail_files: M,
}

fn refused(reason: &str) -> ToolCallError {
    ToolCallError {
        internal_error: anyhow::anyhow!("not readable for shared memory"),
        description: format!("{reason} {SCOPE_NOTE}"),
    }
}

/// `args` with the kinds under `key` cut to `allowed`: all of them when none
/// was named, refused when only others were.
fn limit_kinds(args: &Value, key: &str, allowed: &[&str]) -> ToolResult<Value> {
    let Value::Object(args) = args else {
        return Err(refused("The arguments must be an object."));
    };
    let mut args = args.clone();
    // An inbox or an email filter has nothing left to apply to, and naming
    // agent sessions would search them in place of the kinds.
    args.retain(|name, _| {
        name != "inbox" && name != "agentSessionIds" && !name.starts_with("email")
    });
    let asked: Vec<&str> = args
        .get(key)
        .and_then(Value::as_array)
        .map(|kinds| kinds.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let kinds: Vec<&str> = allowed
        .iter()
        .copied()
        .filter(|kind| asked.is_empty() || asked.contains(kind))
        .collect();
    if kinds.is_empty() {
        return Err(refused("None of the requested kinds can be read."));
    }
    args.insert(key.to_owned(), json!(kinds));
    Ok(Value::Object(args))
}

/// `value` without the messages agents sent: they may quote mail or a calendar.
/// `None` when it is such a message itself.
fn without_agent_messages(value: Value) -> Option<Value> {
    match value {
        Value::Object(fields) => {
            let sender = fields.get("senderId").or_else(|| fields.get("sender_id"));
            if sender
                .and_then(Value::as_str)
                .is_some_and(|sender| sender.starts_with("bot|"))
            {
                return None;
            }
            Some(Value::Object(
                fields
                    .into_iter()
                    .map(|(name, value)| {
                        (name, without_agent_messages(value).unwrap_or(Value::Null))
                    })
                    .collect(),
            ))
        }
        Value::Array(items) => Some(Value::Array(
            items
                .into_iter()
                .filter_map(without_agent_messages)
                .collect(),
        )),
        value => Some(value),
    }
}

/// The document a result or a request names.
fn document_id(value: &Value) -> Option<String> {
    ["id", "documentId", "document_id"]
        .iter()
        .find_map(|key| value.get(key)?.as_str())
        .map(str::to_lowercase)
}

impl<T, M: MailFiles> TeamReadable<T, M> {
    async fn mail_files(&self, ids: &[String]) -> ToolResult<HashSet<String>> {
        self.mail_files
            .from_mail(ids)
            .await
            .map_err(|internal_error| ToolCallError {
                internal_error,
                description: "Could not check where the documents came from. Try again.".into(),
            })
    }

    /// The results under `key` that may be read. Anything else the tool said
    /// is dropped with them: a summary can describe what was removed.
    async fn readable(&self, answer: Value, key: &str) -> ToolResult<Value> {
        let items = match answer {
            Value::Object(mut answer) => match answer.remove(key) {
                Some(Value::Array(items)) => items,
                _ => Vec::new(),
            },
            _ => Vec::new(),
        };
        let documents: Vec<String> = items.iter().filter_map(document_id).collect();
        let from_mail = self.mail_files(&documents).await?;
        let kept: Vec<Value> = items
            .into_iter()
            .filter(|item| match item.get("type").and_then(Value::as_str) {
                Some("document") => document_id(item).is_some_and(|id| !from_mail.contains(&id)),
                Some(kind) => RESULT_TYPES.contains(&kind),
                None => false,
            })
            .filter_map(without_agent_messages)
            .collect();
        Ok(json!({ key: kept }))
    }
}

impl<C, T, M> ToolSet<C> for TeamReadable<T, M>
where
    C: Send + 'static,
    T: ToolSet<C>,
    M: MailFiles,
{
    fn dispatch_tool_call<'a>(
        &'a self,
        context: C,
        request_context: RequestContext,
        tool_name: &'a str,
        json: &'a Value,
    ) -> ToolCallFuture<'a> {
        Box::pin(async move {
            let (kinds_key, kinds, results_key): (_, &[&str], _) = match tool_name {
                "ListEntities" => ("includeTypes", &ENTITY_KINDS, "items"),
                "NameSearch" | "ContentSearch" => ("entityTypes", &SEARCH_KINDS, "results"),
                "ReadContent" | "ReadMetadata" => {
                    let Some(id) = document_id(json) else {
                        return Ok(Err(refused("Name the document to read.")));
                    };
                    match self.mail_files(std::slice::from_ref(&id)).await {
                        Ok(from_mail) if from_mail.is_empty() => {}
                        Ok(_) => {
                            return Ok(Err(refused(
                                "This document came from mail or was written by an agent.",
                            )));
                        }
                        Err(error) => return Ok(Err(error)),
                    }
                    return self
                        .tools
                        .dispatch_tool_call(context, request_context, tool_name, json)
                        .await;
                }
                "ReadChannelMessages" | "ReadChannelThread" | "ReadChannelMessageContext" => {
                    let answer = self
                        .tools
                        .dispatch_tool_call(context, request_context, tool_name, json)
                        .await?;
                    return Ok(
                        answer.map(|answer| without_agent_messages(answer).unwrap_or(Value::Null))
                    );
                }
                _ => return Ok(Err(refused("This tool is not available."))),
            };
            let args = match limit_kinds(json, kinds_key, kinds) {
                Ok(args) => args,
                Err(error) => return Ok(Err(error)),
            };
            let answer = self
                .tools
                .dispatch_tool_call(context, request_context, tool_name, &args)
                .await?;
            Ok(match answer {
                Ok(answer) => self.readable(answer, results_key).await,
                Err(error) => Err(error),
            })
        })
    }

    fn request_schemas(&self) -> Option<Vec<RequestSchema>> {
        let mut schemas = self.tools.request_schemas()?;
        for schema in &mut schemas {
            schema.description = format!("{}\n\n{SCOPE_NOTE}", schema.description);
        }
        Some(schemas)
    }
}

#[cfg(test)]
mod test;
