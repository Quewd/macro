use super::*;
use crate::outbound::fake::FakeFeatureFlags;

fn user() -> MacroUserIdStr<'static> {
    MacroUserIdStr::parse_from_str("macro|local@example.com").unwrap()
}

/// A provider that cannot answer, as PostHog is from a local stack.
fn unreachable() -> FakeFeatureFlags {
    let mut flags = FakeFeatureFlags::default();
    flags.set(user(), Err("PostHog flag load timed out".into()));
    flags
}

#[tokio::test]
async fn a_local_stack_turns_its_keys_on_without_the_provider() {
    let flags = LocalDefaults::new(
        Environment::Local,
        &["enable-routine-suggestions", "enable-suggestions"],
        Some(unreachable()),
    )
    .expect("a local stack always has flags");

    let snapshot = flags.load(&user()).await.expect("no provider is asked");
    assert!(snapshot.is_enabled("enable-routine-suggestions"));
    assert!(snapshot.is_enabled("enable-suggestions"));
    assert!(!snapshot.is_enabled("routine-suggestions-find-work"));
}

#[tokio::test]
async fn a_local_stack_needs_no_provider_key() {
    let flags = LocalDefaults::<FakeFeatureFlags>::new(
        Environment::Local,
        &["enable-routine-suggestions"],
        None,
    )
    .expect("a local stack always has flags");
    assert!(
        flags
            .load(&user())
            .await
            .unwrap()
            .is_enabled("enable-routine-suggestions")
    );
}

#[tokio::test]
async fn a_deployment_asks_the_provider() {
    for environment in [Environment::Develop, Environment::Production] {
        let flags = LocalDefaults::new(
            environment,
            &["enable-routine-suggestions"],
            Some(unreachable()),
        )
        .expect("a provider was given");
        assert!(flags.load(&user()).await.is_err());
        assert!(
            LocalDefaults::<FakeFeatureFlags>::new(
                environment,
                &["enable-routine-suggestions"],
                None
            )
            .is_none()
        );
    }
}
