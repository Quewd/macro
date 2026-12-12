use super::SignInProviders;

#[test]
fn real_clients_turn_their_providers_on() {
    assert_eq!(
        SignInProviders::from_client_ids(
            Some("1234.apps.googleusercontent.com"),
            Some("6f1c2d4e-0000-4000-8000-000000000000")
        ),
        SignInProviders {
            google: true,
            microsoft: true
        }
    );
}

#[test]
fn stub_blank_and_missing_clients_leave_providers_off() {
    let off = SignInProviders::default();
    assert_eq!(
        SignInProviders::from_client_ids(
            Some("local-google-client"),
            Some("local-microsoft-client")
        ),
        off
    );
    assert_eq!(SignInProviders::from_client_ids(Some("  "), None), off);
}

#[test]
fn each_provider_is_judged_on_its_own_client() {
    assert_eq!(
        SignInProviders::from_client_ids(
            Some("1234.apps.googleusercontent.com"),
            Some("local-microsoft-client")
        ),
        SignInProviders {
            google: true,
            microsoft: false
        }
    );
}
