use super::clean_agent_session_name;

#[test]
fn trims_quotes_and_collapses_whitespace() {
    assert_eq!(
        clean_agent_session_name("  \"Fix   Flaky\nTests\"  "),
        "Fix Flaky Tests"
    );
}

#[test]
fn limits_length() {
    let raw = "a".repeat(120);
    assert_eq!(clean_agent_session_name(&raw).len(), 100);
}

mod free_title {
    use super::super::{named_or_from_prompt, title_from_prompt};

    #[test]
    fn a_bare_less_than_and_snake_case_survive() {
        assert_eq!(
            title_from_prompt("fix the a < b check in user_id parsing").as_deref(),
            Some("Fix the a < b check")
        );
        assert_eq!(
            title_from_prompt("rename user_id to owner_id").as_deref(),
            Some("Rename user_id to owner_id")
        );
    }

    #[test]
    fn titles_a_chat_from_its_first_message() {
        assert_eq!(
            title_from_prompt("fix the flaky integration tests").as_deref(),
            Some("Fix the flaky integration tests")
        );
    }

    #[test]
    fn keeps_the_first_line_and_at_most_six_words() {
        assert_eq!(
            title_from_prompt("\n\nplease add caching to the search endpoint so repeat queries are fast.\nThen run tests")
                .as_deref(),
            Some("Add caching to the search endpoint")
        );
    }

    #[test]
    fn drops_markup_and_trailing_punctuation() {
        assert_eq!(
            title_from_prompt(
                "<m-user-mention id=\"1\">Dana</m-user-mention> can you review `auth.rs`?"
            )
            .as_deref(),
            Some("Dana can you review auth.rs")
        );
    }

    #[test]
    fn names_a_leading_mention_instead_of_its_json() {
        assert_eq!(
            title_from_prompt(
                "\n\n<m-user-mention>{\"userId\":\"bot|01a25811-c722-795f-a144-027a076ed2cd\",\"email\":\"Claude\",\"displayName\":\"Claude\"}</m-user-mention> setup test from the setup session, not typed by Eric"
            )
            .as_deref(),
            Some("@Claude setup test from the setup")
        );
        assert_eq!(
            title_from_prompt(
                "<m-user-mention>{\"userId\":\"macro|dana@example.com\",\"email\":\"dana@example.com\"}</m-user-mention> please review the deck"
            )
            .as_deref(),
            Some("@dana please review the deck")
        );
    }

    #[test]
    fn says_nothing_for_an_empty_or_default_prompt() {
        assert_eq!(title_from_prompt("  \n ```\n```  "), None);
        assert_eq!(title_from_prompt("agent session"), None);
    }

    #[test]
    fn falls_back_to_the_free_title_when_the_model_cannot_be_reached() {
        let failed: Result<String, rootcause::Report> = Err(rootcause::report!("401"));
        assert_eq!(
            named_or_from_prompt(failed, "investigate why deploys are failing").unwrap(),
            Some("Investigate why deploys are failing".to_owned())
        );
    }

    #[test]
    fn prefers_the_model_title() {
        assert_eq!(
            named_or_from_prompt(Ok("Investigate Deployment Failures".to_owned()), "x y").unwrap(),
            Some("Investigate Deployment Failures".to_owned())
        );
    }
}
