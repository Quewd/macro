use super::allowed_redirect_uri;

#[test]
fn a_code_returns_only_to_quewd_or_the_apps() {
    for redirect_uri in [
        "https://v2.quewd.com/app",
        "https://quewd.com/app",
        "https://www.quewd.com/app",
        "http://localhost:3000/app",
        "tauri://localhost/app",
        "quewd://login",
    ] {
        assert!(
            allowed_redirect_uri(redirect_uri),
            "{redirect_uri} should be allowed"
        );
    }
}

#[test]
fn any_other_return_address_is_refused() {
    for redirect_uri in [
        "https://evil.com/app",
        "https://quewd.com.evil.com/app",
        "http://quewd.com/app",
        "https://quewd.com/app",
        "javascript:alert(1)",
        "/app",
        "",
    ] {
        assert!(
            !allowed_redirect_uri(redirect_uri),
            "{redirect_uri} should be refused"
        );
    }
}
