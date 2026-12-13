use super::web_origin_in;

#[test]
fn paypal_returns_only_to_this_apps_web_pages() {
    assert_eq!(
        web_origin_in("https://quewd.com/app/services/x", None).as_deref(),
        Some("https://quewd.com")
    );
    assert_eq!(
        web_origin_in("https://app.quewd.com/app/orders", None).as_deref(),
        Some("https://app.quewd.com")
    );
    assert_eq!(
        web_origin_in("https://v2.quewd.com/app/orders", None).as_deref(),
        Some("https://v2.quewd.com")
    );
    // Hosts sign-in keeps for older builds are not checkout pages.
    assert_eq!(web_origin_in("https://macro.com/app", None), None);
    assert_eq!(web_origin_in("https://www.macro.com/app", None), None);
    // localhost only on a local stack.
    assert_eq!(
        web_origin_in("http://localhost:3019/app/orders", None),
        None
    );
    assert_eq!(web_origin_in("https://localhost/app", None), None);
    assert_eq!(web_origin_in("https://evil.example/app", None), None);
    assert_eq!(
        web_origin_in("https://quewd.com.evil.example/app", None),
        None
    );
    assert_eq!(web_origin_in("http://quewd.com/app", None), None);
    assert_eq!(web_origin_in("quewd://app/orders", None), None);
    assert_eq!(web_origin_in("not a url", None), None);
}

#[test]
fn a_local_stack_also_returns_to_its_own_frontend() {
    let local = url::Url::parse("https://dev-box.example:8443").unwrap();
    assert_eq!(
        web_origin_in("http://localhost:3019/app/orders", Some(&local)).as_deref(),
        Some("http://localhost:3019")
    );
    assert_eq!(
        web_origin_in("https://dev-box.example:8443/app/orders", Some(&local)).as_deref(),
        Some("https://dev-box.example:8443")
    );
    assert_eq!(
        web_origin_in("https://dev-box.example:9999/app", Some(&local)),
        None
    );
    assert_eq!(web_origin_in("https://macro.com/app", Some(&local)), None);
}
