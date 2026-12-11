use super::*;

fn values(client_id: &str, client_secret: &str) -> PipedreamEnvValues {
    PipedreamEnvValues {
        client_id: Some(client_id.to_owned()),
        client_secret: Some(client_secret.to_owned()),
        project_id: Some("proj_abc".to_owned()),
        ..Default::default()
    }
}

#[test]
fn local_placeholder_pipedream_credentials_disable_pipedream() {
    // What a stack without real credentials boots with (local_env.rs).
    let settings = pipedream_settings(
        Environment::Production,
        values("local-pipedream-client", "local-pipedream-secret"),
        Vec::new(),
        None,
    );
    assert!(
        settings.is_none(),
        "placeholders must not configure Pipedream"
    );
}

#[test]
fn real_pipedream_credentials_configure_pipedream() {
    let settings = pipedream_settings(
        Environment::Production,
        values("oa_abc123", "pd_secret_value"),
        Vec::new(),
        None,
    );
    assert!(settings.is_some());
}

#[test]
fn a_placeholder_connect_key_leaves_connect_off() {
    assert!(connect_config(Some("local-connect-key")).unwrap().is_none());
    assert!(connect_config(Some("  ")).unwrap().is_none());
}

#[test]
fn github_link_needs_a_real_client() {
    assert!(!github_link_configured(None, None));
    assert!(!github_link_configured(Some("Iv23abc"), None));
    assert!(!github_link_configured(Some(""), Some("secret")));
    assert!(!github_link_configured(
        Some("local-github-client"),
        Some("local-github-client-secret")
    ));
    assert!(github_link_configured(Some("Iv23abc"), Some("real-secret")));
}
