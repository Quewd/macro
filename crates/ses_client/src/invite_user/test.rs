use super::{app_origin, build_user_invite_message};

#[test]
fn escapes_organization_html() {
    let org_name = "R&D <img src=x onerror=alert(1)> &lt;Partners&gt;";
    let result = build_user_invite_message(org_name, "https://macro.com");

    assert!(result.contains(
        "<strong>R&amp;D &lt;img src=x onerror=alert(1)&gt; &amp;lt;Partners&amp;gt;</strong>"
    ));
    assert!(!result.contains(org_name));
}

#[test]
fn logo_keeps_the_png_aspect_ratio() {
    let result = build_user_invite_message("Acme", "https://macro.com");
    let result = result.split_whitespace().collect::<Vec<_>>().join(" ");
    assert!(result.contains(
        r#"src="https://quewd.com/apple-touch-icon.png" width="36" height="36""#
    ));
}

#[test]
fn preserves_organization_text_and_environment_links() {
    for (environment, origin) in [
        ("prod", "https://macro.com"),
        ("staging", "https://staging.macro.com"),
        ("dev", "https://dev.macro.com"),
    ] {
        assert_eq!(app_origin(environment), origin);
        let result = build_user_invite_message("Acme's \"Team\" – 東京", &app_origin(environment));

        assert!(result.contains("<strong>Acme's \"Team\" – 東京</strong>"));
        assert!(result.contains(&format!("href=\"{origin}/app/?login=true\"")));
        assert!(!result.contains("{ORG_NAME}"));
        assert!(!result.contains("{APP_ORIGIN}"));
    }
}

#[test]
fn invite_link_uses_the_configured_app_origin() {
    let result = build_user_invite_message("Acme", "https://app.example.test");
    assert!(result.contains("href=\"https://app.example.test/app/?login=true\""));
    assert!(!result.contains("macro.com/app"));
}
