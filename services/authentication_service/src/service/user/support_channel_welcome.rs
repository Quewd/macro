use std::future::Future;

use channels::domain::models::Sender;
use entity_access::domain::{
    models::{BotAccessScope, EntityType},
    ports::EntityAccessService,
};
use mention_utils::serialize::user_mention;
use messages::domain::{
    api::MessageCommands,
    models::{MessageAttribution, PostMessage, PostMessageNotificationPolicy, SimpleMention},
    service::MessageWrite,
};
use quewd_user_id::user_id::QuewdUserIdStr;
use rootcause::{Report, prelude::ResultExt};
use uuid::Uuid;

#[cfg(test)]
mod test;

/// The channel operation required to post a new user's welcome messages.
pub trait SupportChannelMessageGateway: Send + Sync {
    /// Post a welcome message as `actor`, with the access `on_behalf_of` has
    /// in the channel.
    fn post_message(
        &self,
        actor: Sender,
        on_behalf_of: QuewdUserIdStr<'static>,
        channel_id: Uuid,
        request: PostMessage,
    ) -> impl Future<Output = Result<(), Report>> + Send;
}

/// Posts through the shared message commands with the bot's write access,
/// scoped to the channel owner's current membership.
pub struct AuthorizedSupportChannelMessages<A> {
    messages: std::sync::Arc<dyn MessageCommands>,
    access: std::sync::Arc<A>,
}

impl<A> AuthorizedSupportChannelMessages<A> {
    /// Compose the message writer with the access service that verifies membership.
    pub fn new(messages: std::sync::Arc<dyn MessageCommands>, access: std::sync::Arc<A>) -> Self {
        Self { messages, access }
    }
}

impl<A: EntityAccessService> SupportChannelMessageGateway for AuthorizedSupportChannelMessages<A> {
    async fn post_message(
        &self,
        actor: Sender,
        on_behalf_of: QuewdUserIdStr<'static>,
        channel_id: Uuid,
        request: PostMessage,
    ) -> Result<(), Report> {
        let bot = actor
            .as_bot()
            .ok_or_else(|| rootcause::report!("support messages are posted by Q"))?;
        let access = self
            .access
            .generate_bot_entity_access_receipt::<MessageWrite>(
                bot.bot_id(),
                BotAccessScope::user(on_behalf_of),
                &channel_id.to_string(),
                EntityType::Channel,
            )
            .await
            .context("channel owner must be able to write in the support channel")?;
        self.messages
            .post(access, request)
            .await
            .context("failed to post Quewd support welcome message")?;
        Ok(())
    }
}

/// Post Q's welcome message in a newly created support channel.
pub async fn post_support_channel_welcome(
    gateway: &impl SupportChannelMessageGateway,
    channel_id: &str,
    new_user: QuewdUserIdStr<'static>,
) -> Result<(), Report> {
    let channel_id =
        Uuid::parse_str(channel_id).context("support channel returned an invalid id")?;

    let new_user_mention = user_mention(&new_user)?;

    let welcome = format!(
        "Hey {new_user_mention},\n\
\n\
Welcome to Quewd, we're excited for you to try it out.\n\
\n\
This is your own personal support Channel with the Quewd team.\n\
\n\
If you have any feedback or find any bugs let us know here."
    );
    let mentions = [&new_user].into_iter().map(SimpleMention::user).collect();

    gateway
        .post_message(
            Sender::new_from_bot(bot_id::MACRO_AI_BOT_ID),
            new_user,
            channel_id,
            PostMessage {
                id: None,
                attribution: MessageAttribution::Unprompted,
                notification_policy: PostMessageNotificationPolicy::MentionsOnly,
                content: welcome,
                thread_id: None,
                anchor: None,
                mentions,
                attachments: Vec::new(),
                nonce: None,
            },
        )
        .await?;

    Ok(())
}
