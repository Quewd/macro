use axum::{
    body::Body,
    extract::{FromRequest, Request},
};
use cool_asserts::assert_matches;

use super::*;

#[test]
fn allowed_original_urls_are_accepted() {
    for original_url in [
        "quewd://login",
        "quewd:///welcome",
        "macro://login",
        "macro:///welcome",
        "macro:///otherthing",
        "macro://otherthing/path",
        "tauri://localhost/app/login",
        "http://tauri.localhost/app/login",
        "https://tauri.localhost/app/login",
        "http://localhost:3000/app/login",
        "https://localhost/app/login",
        "https://quewd.com/app/login",
        "https://www.quewd.com/app/login",
        "https://v2.quewd.com/app/login",
        "https://v2.quewd.com:443/app",
    ] {
        let original_url = Url::parse(original_url).expect("test URL should parse");
        assert!(
            is_allowed_original_url(&original_url),
            "{original_url} should be allowed"
        );
    }
}

#[test]
fn untrusted_original_urls_are_rejected() {
    for original_url in [
        "https://example.com/app/login",
        "https://quewd.com.example.com/app/login",
        "https://www.quewd.com.example.com/app/login",
        "https://staging.quewd.com/app/login",
        "http://quewd.com/app/login",
        "http://www.quewd.com/app/login",
        "http://dev.quewd.com/app/login",
        "tauri://example.com/app/login",
        "http://127.0.0.1:3000/app/login",
        "javascript:alert('redirected')",
        // Only Quewd's own hosts, matched whole.
        "https://evil.com/app/login",
        "https://quewd.com.evil.com/app/login",
        "https://evilquewd.com/app/login",
        "https://v3.quewd.com/app/login",
        "http://quewd.com/app/login",
        "http://v2.quewd.com/app/login",
        // Macro's hosts are not Quewd's: an open redirect.
        "https://quewd.com/app/login",
        "https://www.quewd.com/app/login",
        "https://dev.quewd.com/app/login",
    ] {
        let original_url = Url::parse(original_url).expect("test URL should parse");
        assert!(
            !is_allowed_original_url(&original_url),
            "{original_url} should be rejected"
        );
    }
}

/// A userinfo prefix makes the URL *start* with an allowed host while the
/// browser goes to the host after the `@`. Built at runtime so it does not
/// read as an email address.
#[test]
fn a_quewd_userinfo_prefix_does_not_pass_for_quewd() {
    let original_url = format!("https://{}@{}/app/login", "quewd.com", "evil.com");
    let original_url = Url::parse(&original_url).expect("test URL should parse");
    assert_eq!(original_url.host_str(), Some("evil.com"));
    assert!(original_url.as_str().starts_with("https://quewd.com"));
    assert!(
        !is_allowed_original_url(&original_url),
        "{original_url} should be rejected"
    );
}

/// Userinfo has no business in a return address on any scheme: it only
/// disguises where the browser goes. Built at runtime so the strings do not
/// read as email addresses.
#[test]
fn a_return_address_with_userinfo_is_rejected() {
    for (scheme, userinfo, rest) in [
        ("https", "quewd.com", "v2.quewd.com/app/login"),
        ("https", "user", "quewd.com/app/login"),
        ("https", "user:secret", "www.quewd.com/app/login"),
        ("https", ":secret", "v2.quewd.com/app/login"),
        ("http", "user", "localhost:3000/app/login"),
        ("https", "user", "localhost/app/login"),
        ("tauri", "user", "localhost/app/login"),
        ("quewd", "user", "login"),
    ] {
        let original_url = format!("{scheme}://{userinfo}@{rest}");
        let original_url = Url::parse(&original_url).expect("test URL should parse");
        assert!(
            !is_allowed_original_url(&original_url),
            "{original_url} should be rejected"
        );
    }
}

/// Quewd's hosts are served on the default https port only; another port on
/// the same host is a different service. Local stacks keep their ports.
#[test]
fn quewd_hosts_with_an_explicit_port_are_rejected_but_localhost_keeps_its_ports() {
    for original_url in [
        "https://quewd.com:8443/app/login",
        "https://www.quewd.com:80/app/login",
        "https://v2.quewd.com:444/app/login",
        "https://v2.quewd.com:3000/app/login",
    ] {
        let original_url = Url::parse(original_url).expect("test URL should parse");
        assert!(
            !is_allowed_original_url(&original_url),
            "{original_url} should be rejected"
        );
    }
    for original_url in [
        "https://v2.quewd.com:443/app/login",
        "https://localhost:8443/app/login",
        "http://localhost:5173/app/login",
        "https://tauri.localhost:1430/app/login",
    ] {
        let original_url = Url::parse(original_url).expect("test URL should parse");
        assert!(
            is_allowed_original_url(&original_url),
            "{original_url} should be allowed"
        );
    }
}

/// Signing in with Google asks for identity only. Mail and contacts are asked
/// for by `/link/gmail`, when someone connects an inbox. Installed apps and
/// old links still name the mail provider here, so the server decides.
#[test]
fn a_google_sign_in_never_uses_the_mail_provider() {
    assert_eq!(sign_in_provider("google_gmail"), "google");
    assert_eq!(sign_in_provider("google"), "google");
    assert_eq!(sign_in_provider("microsoft"), "microsoft");
    assert_eq!(sign_in_provider("Apple"), "Apple");
}

#[test]
fn microsoft_sign_in_asks_for_the_account_picker() {
    assert_eq!(sign_in_prompt("microsoft"), Some("select_account"));
    assert_eq!(sign_in_prompt("google"), None);
    assert_eq!(sign_in_prompt("google_gmail"), None);
    assert_eq!(sign_in_prompt("github"), None);
}

#[test]
fn redacted_url_strips_credentials_query_and_fragment_but_keeps_path() {
    let url =
        Url::parse("https://alice:secret@evil.example.com/app/login?token=abc123#access_token=xyz")
            .expect("test URL should parse");
    let redacted = redact_original_url_for_logging(&url);
    assert_eq!(redacted.as_str(), "https://evil.example.com/app/login");
}

#[test]
fn redacted_url_handles_cannot_be_a_base_urls() {
    let url = Url::parse("mailto:alice@example.com?subject=hi").expect("test URL should parse");
    let redacted = redact_original_url_for_logging(&url);
    assert_eq!(redacted.as_str(), "mailto:alice@example.com");
}

#[tokio::test]
async fn it_works_with_no_params() {
    let request = Request::builder()
        .uri("https://example.com")
        .body(Body::from(()))
        .unwrap();

    let extracted = Query::<LoginQueryParams>::from_request(request, &())
        .await
        .expect("it should extract");

    assert_matches!(
        extracted,
        Query(LoginQueryParams {
            idp_name: None,
            idp_id: None,
            login_hint: None,
            original_url: None,
            is_mobile: false,
            referral_code: None,
            is_agent: false,
            fbp: None,
            fbc: None,
        })
    );
}

#[tokio::test]
async fn it_works_with_mobile() {
    let request = Request::builder()
        .uri("https://example.com?is_mobile=true")
        .body(Body::from(()))
        .unwrap();

    let extracted = Query::<LoginQueryParams>::from_request(request, &())
        .await
        .expect("it should extract");

    assert_matches!(
        extracted,
        Query(LoginQueryParams {
            idp_name: None,
            idp_id: None,
            login_hint: None,
            original_url: None,
            is_mobile: true,
            referral_code: None,
            is_agent: false,
            fbp: None,
            fbc: None,
        })
    );
}

#[tokio::test]
async fn it_works_with_mobile_false() {
    let request = Request::builder()
        .uri("https://example.com?is_mobile=false")
        .body(Body::from(()))
        .unwrap();

    let extracted = Query::<LoginQueryParams>::from_request(request, &())
        .await
        .expect("it should extract");

    assert_matches!(
        extracted,
        Query(LoginQueryParams {
            idp_name: None,
            idp_id: None,
            login_hint: None,
            original_url: None,
            is_mobile: false,

            referral_code: None,
            is_agent: false,
            fbp: None,
            fbc: None,
        })
    );
}

#[tokio::test]
async fn it_fails_with_mobile_garbage() {
    let request = Request::builder()
        .uri("https://example.com?is_mobile=garbage")
        .body(Body::from(()))
        .unwrap();
    let _rejection = Query::<LoginQueryParams>::from_request(request, &())
        .await
        .unwrap_err();
}

#[tokio::test]
async fn it_works_with_everything() {
    let request = Request::builder().uri("https://example.com?is_mobile=true&idp_name=testing&referral_code=code&idp_id=something&login_hint=myhint&original_url=https%3A%2F%2Fexample.com").body(Body::from(())).unwrap();

    let extracted = Query::<LoginQueryParams>::from_request(request, &())
        .await
        .expect("it should extract");

    assert_matches!(extracted, Query(LoginQueryParams {
       idp_name: Some(idp_name),
       idp_id: Some(idp_id),
       login_hint: Some(login_hint),
       original_url: Some(original_url),
       is_mobile: true,
        referral_code: Some(code),
       is_agent: false, fbp: None, fbc: None
    }) => {
        assert_eq!(idp_name, "testing");
        assert_eq!(idp_id, "something");
        assert_eq!(login_hint, "myhint");
        assert_eq!(original_url.0.as_str(), "https://example.com/");
        assert_eq!(code, "code");
    });
}

#[tokio::test]
async fn it_works_with_macro_scheme() {
    let request = Request::builder().uri("https://example.com/login/sso?original_url=macro%3A%2F%2Flogin&idp_name=google&is_mobile=true").body(Body::from(())).unwrap();

    let extracted = Query::<LoginQueryParams>::from_request(request, &())
        .await
        .expect("it should extract");

    assert_matches!(extracted, Query(LoginQueryParams {
       idp_name: Some(idp_name),
       idp_id: None,
       login_hint: None,
       original_url: Some(original_url),
       is_mobile: true,
       referral_code: _,
       is_agent: false, fbp: None, fbc: None
    }) => {
        assert_eq!(idp_name, "google");
        assert_eq!(original_url.0.as_str(), "macro://login");
    });
}

#[tokio::test]
async fn it_works_with_double_encoded_scheme() {
    let request = Request::builder().uri("https://example.com/login/sso?original_url=https%253A%252F%252Fexample.com&idp_name=google&is_mobile=true").body(Body::from(())).unwrap();

    let extracted = Query::<LoginQueryParams>::from_request(request, &())
        .await
        .expect("it should extract");

    assert_matches!(extracted, Query(LoginQueryParams {
       idp_name: Some(idp_name),
       idp_id: None,
       login_hint: None,
       original_url: Some(original_url),
       is_mobile: true,
       referral_code: _,
       is_agent: false, fbp: None, fbc: None
    }) => {
        assert_eq!(idp_name, "google");
        assert_eq!(original_url.0.as_str(), "https://example.com/");
    });
}

#[test]
fn local_frontend_origin_is_accepted_only_when_configured() {
    let origin = Url::parse("https://peter-dev:29809").unwrap();
    for path in ["/app/login", "/app/inbox-link-callback"] {
        let url = origin.join(path).unwrap();
        assert!(is_allowed_original_url_with_local_origin(
            &url,
            Some(&origin)
        ));
        assert!(!is_allowed_original_url_with_local_origin(&url, None));
    }
}

#[test]
fn local_frontend_origin_requires_exact_https_origin_without_credentials() {
    let origin = Url::parse("https://peter-dev:29809").unwrap();
    for candidate in [
        "http://peter-dev:29809/app/login",
        "https://peter-dev:29810/app/login",
        "https://peter-dev/app/login",
        "https://peter-dev.evil.example:29809/app/login",
        "https://evil.example:29809/app/login",
        "https://user:password@peter-dev:29809/app/login",
        "https://user@peter-dev:29809/app/login",
    ] {
        let url = Url::parse(candidate).unwrap();
        assert!(
            !is_allowed_original_url_with_local_origin(&url, Some(&origin)),
            "{url}"
        );
    }
    let http_origin = Url::parse("http://peter-dev:29809").unwrap();
    assert!(!is_allowed_original_url_with_local_origin(
        &http_origin,
        Some(&http_origin)
    ));
}

#[test]
fn it_should_read_the_agent_signup_flag() {
    let query: Query<LoginQueryParams> = Query::try_from_uri(
        &"http://test/login/sso?idp_name=Google&is_agent=true"
            .parse()
            .unwrap(),
    )
    .unwrap();

    assert!(query.is_agent);
}

#[test]
fn it_reads_meta_click_ids() {
    let query: Query<LoginQueryParams> = Query::try_from_uri(
        &"http://test/login/sso?idp_name=Google&fbp=fb.1.2.3&fbc=fb.1.4.Ab"
            .parse()
            .unwrap(),
    )
    .unwrap();

    assert_eq!(query.fbp.as_deref(), Some("fb.1.2.3"));
    assert_eq!(query.fbc.as_deref(), Some("fb.1.4.Ab"));
}
