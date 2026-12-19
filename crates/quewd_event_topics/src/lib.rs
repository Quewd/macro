#![deny(missing_docs)]
//! Defines all topics for kafka.
//! This file is also programmatically grabbed in infra to ensure all kafka topics are created.

#[cfg(test)]
mod test;

use sealed::sealed;

/// Errors that can occur for a Topic
#[derive(Debug, thiserror::Error)]
pub enum TopicError {
    /// The Kafka topic name is not known to this broker crate.
    #[error("unknown event topic: {0}")]
    UnknownTopic(String),
}

/// A Topic is mapped to a Kafka topic that events can be published to.
#[sealed]
pub trait Topic: Copy + Send + Sync + 'static {
    /// the statically known string name of this topic
    const TOPIC_STR: &'static str;
}

/// Defines each topic struct with its `Topic` impl, plus [`all_topic_names`]
/// so every declared topic is automatically included in the registry.
macro_rules! topics {
    ($($(#[$meta:meta])* $name:ident => $topic:literal),* $(,)?) => {
        $(
            $(#[$meta])*
            #[derive(Default, Debug, Clone, Copy, PartialEq, Eq, Hash)]
            pub struct $name;

            #[sealed]
            impl Topic for $name {
                const TOPIC_STR: &'static str = $topic;
            }
        )*

        /// The names of all Kafka topics defined in this crate.
        pub fn all_topic_names() -> &'static [&'static str] {
            &[$($name::TOPIC_STR),*]
        }
    };
}

topics! {
    /// Example kafka topic.
    QuewdExampleTopic => "macro.example",
    /// Bot lifecycle events (created / updated / deleted).
    QuewdBotsTopic => "macro.bots",
    /// Call lifecycle and recording events.
    QuewdCallsTopic => "macro.calls",
    /// Public call notifications for webhooks and event streams.
    QuewdCallNotificationsTopic => "macro.call_notifications",
    /// Document lifecycle events (created / updated / deleted / copied).
    QuewdDocumentsTopic => "macro.documents",
    /// Committed GitHub pull request updates.
    QuewdGithubPullRequestsTopic => "macro.github_pull_requests",
    /// Every delivery the GitHub App verified, whatever its event.
    QuewdGithubWebhooksTopic => "macro.github_webhooks",
    /// User-scoped full Soup items produced from entity updates.
    QuewdSoupRealtimeTopic => "macro.soup",
    /// Project lifecycle events (created, updated, deleted, restored, permanently deleted, and uploaded).
    QuewdProjectsTopic => "macro.projects",
    /// Initiative lifecycle and task membership changes.
    QuewdInitiativesTopic => "macro.initiatives",
    /// Property definition, option, and entity property value mutation events.
    QuewdPropertiesTopic => "macro.properties",
    /// Team lifecycle, invite, and membership events.
    QuewdTeamsTopic => "macro.teams",
    /// Channel lifecycle, message, participant, and attachment events.
    QuewdChannelsTopic => "macro.channels",
    /// Shared channel and document message events.
    QuewdMessagesTopic => "macro.messages",
    /// Committed channel changes, hydrated and addressed to the channel's participants.
    QuewdChannelTimelineTopic => "macro.channel_timeline",
    /// Signals telling the agent harness to open or feed an agent session.
    QuewdAgentSessionsTopic => "macro.agent_sessions",
    /// Email lifecycle events (links, messages, threads, labels).
    QuewdEmailTopic => "macro.email",
    /// Webhook configuration lifecycle events (created / updated / deleted / validated).
    QuewdWebhooksTopic => "macro.webhooks",
    /// Entity mention events (created / deleted) across channels and docs.
    QuewdMentionsTopic => "macro.mentions",
    /// Notifications awaiting delivery through WebSocket connections.
    QuewdNotificationsTopic => "macro.notifications",
    /// Recorded activity rows awaiting delivery to realtime subscribers.
    QuewdActivityTopic => "macro.activity",
    /// AI chat lifecycle and message events.
    QuewdChatsTopic => "macro.chats",
    /// Calendar event changes, from provider sync and user mutations alike.
    QuewdCalendarTopic => "macro.calendar",
    /// Agent session lifecycle facts: opened, turns, waiting for input, settled, stopped, renamed, deleted.
    QuewdAgentSessionLifecycleTopic => "macro.agent_session_lifecycle",
    /// Retired: runs of appended agent session log frames now travel over a
    /// Redis Stream (`agent_session_realtime::outbound::redis_stream`). Kept
    /// declared until every harness task publishing here has been replaced;
    /// remove it, and its cluster topic, after that rollout.
    QuewdAgentSessionLogTopic => "macro.agent_session_log",
    /// Database lifecycle (created, renamed, trashed, restored, purged) and table-change events.
    QuewdDatabasesTopic => "macro.databases",
    /// Form lifecycle (created, renamed, trashed, restored, purged), sharing and response events.
    QuewdFormsTopic => "macro.forms",
    /// User profile changes, such as a new profile picture.
    QuewdUsersTopic => "macro.users",
    /// Vault facts addressed to one account, such as a resolved agent access request.
    QuewdPasswordsTopic => "macro.passwords",
    /// Id-only hints that a team vault's metadata changed, keyed by vault.
    QuewdPasswordVaultTopic => "macro.password_vault",
    /// Facts about an agent teammate's own mailbox, addressed to that agent, such as mail received.
    QuewdAgentMailTopic => "macro.agent_mail",
    /// Time logged on tasks: entries logged, edited and deleted, with the task's new total.
    QuewdTimeEntriesTopic => "macro.time_entries",
}
