//! Find the owner's past chats on the topic of the calling session.

use std::sync::Arc;

use ai_toolset::{
    AsyncTool, RequestContext, ServiceContext, ToolAnnotated, ToolAnnotations, ToolCallError,
    ToolResult,
};
use async_trait::async_trait;
use chrono::{DateTime, Utc};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::domain::model::AgentSessionId;
use crate::domain::session_merge::RelatedChats;

/// The calling session and the owner's past chats.
#[derive(Clone)]
pub struct RelatedChatsContext {
    /// The past chats.
    pub chats: Arc<dyn RelatedChats>,
    /// Session resolved from the request credential.
    pub session: AgentSessionId,
    /// Quewd app origin, for links to the chats.
    pub app_url: Arc<str>,
}

/// Find past chats on the same topic.
#[derive(Debug, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[schemars(
    title = "find_related_chats",
    description = "Find this person's own past chats (idle for a day or more) whose title or merged summary is about the same topic as this one. Use it when the request refers to earlier work you have no record of here. Read a chat that looks right before relying on it."
)]
pub struct FindRelatedChats {
    /// What to look for.
    #[schemars(
        description = "A few words naming the subject. Leave out to use this chat's own title."
    )]
    #[serde(default)]
    pub topic: Option<String>,
}

/// The past chats found, best match first.
#[derive(Debug, Serialize, JsonSchema)]
pub struct FoundChats {
    /// The chats; empty when none match.
    pub chats: Vec<FoundChat>,
}

/// One past chat.
#[derive(Debug, Serialize, JsonSchema)]
pub struct FoundChat {
    /// The chat's id.
    pub id: String,
    /// Its title.
    pub title: String,
    /// Its page in the Quewd app.
    pub url: String,
    /// When it was last active.
    pub last_active_at: DateTime<Utc>,
    /// Whether it is archived.
    pub archived: bool,
    /// What it covered, when it was merged into another chat.
    pub summary: Option<String>,
}

impl ToolAnnotated for FindRelatedChats {
    const ANNOTATIONS: ToolAnnotations = ToolAnnotations::read_only("Find related chats");
}

#[async_trait]
impl AsyncTool<RelatedChatsContext> for FindRelatedChats {
    type Output = FoundChats;

    #[tracing::instrument(skip_all, err)]
    async fn call(
        &self,
        context: ServiceContext<RelatedChatsContext>,
        request: RequestContext,
    ) -> ToolResult<FoundChats> {
        let topic = self
            .topic
            .as_deref()
            .map(str::trim)
            .filter(|topic| !topic.is_empty());
        let chats = context
            .chats
            .related(context.session, &request.user_id, topic)
            .await
            .map_err(|error| ToolCallError {
                description: "Could not look for past chats.".to_owned(),
                internal_error: error.into(),
            })?;
        Ok(FoundChats {
            chats: chats
                .into_iter()
                .map(|chat| FoundChat {
                    id: chat.id.to_string(),
                    title: chat.name,
                    url: format!(
                        "{}/app/agent/{}",
                        context.app_url.trim_end_matches('/'),
                        chat.id
                    ),
                    last_active_at: chat.modified_at,
                    archived: chat.archived,
                    summary: chat.summary,
                })
                .collect(),
        })
    }
}
