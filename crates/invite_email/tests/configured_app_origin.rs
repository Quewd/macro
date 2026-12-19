//! Its own test binary: the origin is read from the process environment.

use invite_email::{
    CallInvite, ChannelInviteMetadata, ColleagueJoinedMacro, InviteToMacro, InviteToTeamMetadata,
    InviteePlan, ReferralCode,
};
use notification::domain::models::NotificationExtEmail;
use quewd_user_id::email::EmailStr;
use quewd_user_id::user_id::MacroUserIdStr;
use uuid::Uuid;

#[test]
fn an_invite_opens_the_configured_app_on_a_single_host_deployment() {
    // SAFETY: the only test in this process, set before anything reads it.
    unsafe {
        std::env::set_var("ENVIRONMENT", "local");
        std::env::set_var("OVERRIDE_APP_SERVICE_URL", "https://app.example.test");
    }

    for (is_agent, link) in [
        (false, "https://app.example.test/app/team-invite?id="),
        (
            true,
            "https://app.example.test/app/signup/agent?team_invite=",
        ),
    ] {
        let invite = InviteToTeamMetadata {
            team_name: "Acme".to_string(),
            team_id: Uuid::nil(),
            team_invite_id: Uuid::nil(),
            invited_by: MacroUserIdStr::try_from_email("sender@example.com").unwrap(),
            role: None,
            sender_profile_picture_url: None,
            invitee_plan: InviteePlan::Free,
            reminder: false,
            is_agent,
            inviter_name: None,
        };

        let body = invite.format_email().body;

        assert!(body.contains(link), "{link} is missing");
        assert_names_no_other_host(&body);
    }

    let sender = || MacroUserIdStr::try_from_email("sender@example.com").unwrap();
    let recipient = || EmailStr::try_from("new@example.com".to_owned()).unwrap();
    let emails = [
        InviteToMacro {
            recipient_email: recipient(),
            referral_code: ReferralCode("code".to_owned()),
            sender_profile_picture_url: None,
            sender_name: None,
            sender_email: None,
        }
        .format_email(),
        ChannelInviteMetadata {
            invited_by: sender(),
            channel_name: "general".to_owned(),
            is_direct_message: false,
            message_id: None,
            email_recipient: None,
            message_content: Some("Hi".to_owned()),
            sender_profile_picture_url: None,
        }
        .format_email(),
        CallInvite {
            title: "Planning".to_owned(),
            share_token: "token".to_owned(),
            invited_by: sender(),
            recipient_email: "new@example.com".to_owned(),
        }
        .format_email(),
        ColleagueJoinedMacro {
            team_name: "Acme".to_owned(),
            joined_by: sender(),
            joined_name: None,
            recipient_email: recipient(),
        }
        .format_email(),
    ];
    for email in emails {
        assert!(
            email.body.contains("https://app.example.test/app/"),
            "{}",
            email.body
        );
        assert_names_no_other_host(&email.subject);
        assert_names_no_other_host(&email.body);
    }
}

fn assert_names_no_other_host(text: &str) {
    assert!(!text.contains("quewd.com"), "{text}");
    assert!(!text.contains("localhost"), "{text}");
    assert!(!text.contains("Macro"), "{text}");
}
