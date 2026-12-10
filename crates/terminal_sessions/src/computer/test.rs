use super::*;

#[test]
fn reads_the_harness_and_what_it_runs_and_nothing_else() {
    let profile = r#"
[quewd]
api_url = "http://localhost:8101/agent-harness"
[harness]
command = "/Users/me/.quewd-desktop/adapters/x/node_modules/.bin/codex-acp"
args = []
[credentials]
harness_id = "01a25903-edcc-7551-8136-401d3cfdfd71"
secret = "not-served"
"#;
    let helper = helper(profile).unwrap();
    assert_eq!(helper.runs, Runs::Codex);
    assert_eq!(helper.harness_id, "01a25903-edcc-7551-8136-401d3cfdfd71");
    assert!(
        !serde_json::to_string(&helper)
            .unwrap()
            .contains("not-served")
    );
}

#[test]
fn knows_claude_code_codex_and_hermes() {
    assert_eq!(runs("/x/claude-agent-acp", &[]), Some(Runs::ClaudeCode));
    assert_eq!(runs("/x/codex-acp", &[]), Some(Runs::Codex));
    assert_eq!(runs("/x/hermes", &["acp".to_owned()]), Some(Runs::Hermes));
    assert_eq!(runs("/x/hermes", &[]), None);
    assert_eq!(runs("/bin/sh", &[]), None);
}

#[test]
fn an_unpaired_profile_is_no_helper() {
    assert!(helper("[harness]\ncommand = \"/x/codex-acp\"\n").is_none());
}
