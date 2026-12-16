//! Its own test binary: the origin is read from the process environment.

use invite_email::{InviteToTeamMetadata, InviteePlan};
use notification::domain::models::NotificationExtEmail;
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
        assert!(!body.contains("localhost"));
    }
}
