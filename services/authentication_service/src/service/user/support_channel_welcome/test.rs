use std::sync::{Arc, Mutex};

use super::*;

#[derive(Clone, Default)]
struct RecordingGateway {
    posted: Arc<Mutex<Vec<PostedWelcomeMessage>>>,
}

struct PostedWelcomeMessage {
    actor: Sender,
    on_behalf_of: MacroUserIdStr<'static>,
    channel_id: Uuid,
    request: PostMessage,
}

impl SupportChannelMessageGateway for RecordingGateway {
    async fn post_message(
        &self,
        actor: Sender,
        on_behalf_of: MacroUserIdStr<'static>,
        channel_id: Uuid,
        request: PostMessage,
    ) -> Result<(), Report> {
        self.posted.lock().unwrap().push(PostedWelcomeMessage {
            actor,
            on_behalf_of,
            channel_id,
            request,
        });
        Ok(())
    }
}

fn user_id(email: &str) -> MacroUserIdStr<'static> {
    MacroUserIdStr::try_from_email(email).unwrap()
}

const NEW_USER_MENTION: &str = "<m-user-mention>{\"userId\":\"macro|new.user@example.com\",\"email\":\"new.user@example.com\"}</m-user-mention>";

fn expected_welcome() -> String {
    format!(
        concat!(
            "Hey {new_user},\n",
            "\n",
            "Welcome to Quewd, we're excited for you to try it out.\n",
            "\n",
            "This is your own personal support Channel with the Quewd team.\n",
            "\n",
            "If you have any feedback or find any bugs let us know here.",
        ),
        new_user = NEW_USER_MENTION,
    )
}

#[tokio::test]
async fn posts_the_welcome_message() {
    let channel_id = Uuid::new_v4();
    let gateway = RecordingGateway::default();

    post_support_channel_welcome(
        &gateway,
        &channel_id.to_string(),
        user_id("new.user@example.com"),
    )
    .await
    .unwrap();

    let posted = gateway.posted.lock().unwrap();
    let [welcome] = posted.as_slice() else {
        panic!("expected exactly one posted message, got {}", posted.len());
    };

    assert_eq!(welcome.channel_id, channel_id);
    assert_eq!(welcome.actor, Sender::new_from_bot(bot_id::MACRO_AI_BOT_ID));
    assert_eq!(welcome.on_behalf_of, user_id("new.user@example.com"));
    assert!(
        !welcome.request.content.contains("quewd.com"),
        "the welcome must not mention anyone from the old company"
    );
    assert_eq!(welcome.request.content, expected_welcome());
    assert_eq!(
        welcome.request.mentions,
        vec![SimpleMention::user(&user_id("new.user@example.com"))]
    );
    assert_eq!(welcome.request.thread_id, None);
    assert!(welcome.request.attachments.is_empty());
    assert_eq!(welcome.request.nonce, None);
    assert_eq!(
        welcome.request.notification_policy,
        PostMessageNotificationPolicy::MentionsOnly
    );
    assert_eq!(welcome.request.attribution, MessageAttribution::Unprompted);
    assert!(welcome.request.anchor.is_none());
}

#[tokio::test]
async fn rejects_an_invalid_channel_id_without_posting() {
    let gateway = RecordingGateway::default();

    let error =
        post_support_channel_welcome(&gateway, "not-a-uuid", user_id("new.user@example.com"))
            .await
            .unwrap_err();

    assert_eq!(
        error.downcast_current_context::<&str>().copied(),
        Some("support channel returned an invalid id")
    );
    assert!(gateway.posted.lock().unwrap().is_empty());
}
