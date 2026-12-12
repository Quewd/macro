use super::web_origin;

#[test]
fn paypal_returns_only_to_this_apps_web_pages() {
    assert_eq!(
        web_origin("https://quewd.com/app/services/x").as_deref(),
        Some("https://quewd.com")
    );
    assert_eq!(
        web_origin("http://localhost:3019/app/orders").as_deref(),
        Some("http://localhost:3019")
    );
    assert_eq!(web_origin("https://evil.example/app"), None);
    assert_eq!(web_origin("https://quewd.com.evil.example/app"), None);
    assert_eq!(web_origin("https://user:pw@quewd.com/app"), None);
    assert_eq!(web_origin("quewd://app/orders"), None);
    assert_eq!(web_origin("not a url"), None);
}
