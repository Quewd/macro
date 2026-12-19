//! [`QuewdSource`] over the user's own quewd.com MCP connection, the one the
//! connectors services count for the app `quewd` (the `mcp_overlays` row points
//! the slug at https://quewd.com/mcp). Signing in is quewd.com's consent screen.

use crate::source::{QuewdSource, SourceError};
use ai_toolset::{RequestContext, ToolSet};
use async_trait::async_trait;
use connectors::{ConnectorId, McpConnectionsService, Sought};
use quewd_user_id::user_id::QuewdUserIdStr;
use serde_json::Value;
use std::sync::Arc;

/// The app slug the overlay migration registers.
pub const QUEWD_APP: &str = "quewd";

pub struct McpQuewdSource<S: McpConnectionsService> {
    connections: Arc<S>,
    user: QuewdUserIdStr<'static>,
}

impl<S: McpConnectionsService> McpQuewdSource<S> {
    pub fn new(connections: Arc<S>, user: QuewdUserIdStr<'static>) -> Self {
        Self { connections, user }
    }
}

/// `quewd__list_brands` and `list_brands` both name `list_brands`.
fn suffix(name: &str) -> &str {
    name.rsplit_once("__").map_or(name, |(_, tool)| tool)
}

/// Answers arrive as structured JSON or as JSON text; anything else is a bad shape.
fn decode(v: Value) -> Result<Value, SourceError> {
    match v {
        Value::String(text) => serde_json::from_str(&text).map_err(|_| SourceError::BadShape),
        other => Ok(other),
    }
}

fn classify(text: &str) -> SourceError {
    let t = text.to_ascii_lowercase();
    if t.contains("429") || t.contains("rate") && t.contains("limit") {
        SourceError::RateLimited
    } else {
        SourceError::Other
    }
}

#[async_trait]
impl<S: McpConnectionsService> QuewdSource for McpQuewdSource<S> {
    async fn call(&self, tool: &str, args: Value) -> Result<Value, SourceError> {
        let app = ConnectorId::parse(QUEWD_APP).map_err(|_| SourceError::Other)?;
        let connections = self
            .connections
            .connections_to(&self.user, Sought::App(&app))
            .await
            .map_err(|_| SourceError::Other)?;
        let handle = connections
            .handles()
            .find(|h| matches!(h.key(), connectors::ConnectorKey::App(a) if *a == app))
            .ok_or(SourceError::NotConnected)?;
        let tools = self.connections.toolset(std::slice::from_ref(handle)).await;
        let name = ToolSet::<()>::request_schemas(&tools)
            .unwrap_or_default()
            .into_iter()
            .map(|s| s.name)
            .find(|n| suffix(n) == tool)
            .ok_or(SourceError::NotConnected)?;
        let out = ToolSet::<()>::try_tool_call(
            &tools,
            (),
            RequestContext::new(self.user.clone()),
            &name,
            &args,
        )
        .await
        .map_err(|e| classify(&e.to_string()))?
        .map_err(|e| classify(&e.description))?;
        decode(out)
    }
}
