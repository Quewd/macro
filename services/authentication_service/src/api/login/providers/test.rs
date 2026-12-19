use super::SignInProviders;

const PUBLIC: &str = "https://auth.quewd.com";
const GOOGLE: &str = "1234.apps.googleusercontent.com";
const APPLE: &str = "com.quewd.signin";
const MICROSOFT: &str = "6f1c2d4e-0000-4000-8000-000000000000";

#[test]
fn real_clients_behind_a_public_sign_in_turn_their_providers_on() {
    assert_eq!(
        SignInProviders::new(PUBLIC, Some(GOOGLE), Some(MICROSOFT), Some(APPLE)),
        SignInProviders {
            google: true,
            microsoft: true,
            apple: true
        }
    );
}

#[test]
fn stub_blank_and_missing_clients_leave_providers_off() {
    let off = SignInProviders::default();
    assert_eq!(
        SignInProviders::new(
            PUBLIC,
            Some("local-google-client"),
            Some("local-microsoft-client"),
            Some("local-apple-client")
        ),
        off
    );
    assert_eq!(SignInProviders::new(PUBLIC, Some("  "), None, None), off);
}

#[test]
fn each_provider_is_judged_on_its_own_client() {
    assert_eq!(
        SignInProviders::new(PUBLIC, Some(GOOGLE), Some("local-microsoft-client"), None),
        SignInProviders {
            google: true,
            microsoft: false,
            apple: false
        }
    );
}

/// V2 today: a real-format Google client id, but sign-in goes to FusionAuth
/// on localhost:9011, which no visitor's browser can reach.
#[test]
fn a_sign_in_no_visitor_can_reach_turns_every_provider_off() {
    for sign_in in [
        "http://localhost:9011",
        "https://localhost:9011",
        "http://127.0.0.1:9011",
        "http://[::1]:9011",
        "http://fusionauth.localhost",
        "http://auth.quewd.com",
        "http://fusionauth:9011",
        "http://10.0.0.5:9011",
        "not a url",
        "",
    ] {
        assert_eq!(
            SignInProviders::new(sign_in, Some(GOOGLE), Some(MICROSOFT), Some(APPLE)),
            SignInProviders::default(),
            "{sign_in}"
        );
    }
}
