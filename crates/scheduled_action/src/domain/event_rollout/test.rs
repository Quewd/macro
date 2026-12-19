use super::*;
use feature_flags::{FlagSnapshot, FlagValue, outbound::fake::FakeFeatureFlags};

fn user(email: &str) -> MacroUserIdStr<'static> {
    MacroUserIdStr::try_from(format!("macro|{email}")).unwrap()
}

#[tokio::test]
async fn event_routines_follow_each_owners_flag() {
    let mut flags = FakeFeatureFlags::default();
    flags.set(
        user("on@quewd.com"),
        Ok(FlagSnapshot::new([(
            EVENT_ROUTINES_FLAG.to_owned(),
            FlagValue::Boolean(true),
        )])),
    );
    flags.set(user("off@quewd.com"), Ok(FlagSnapshot::default()));
    flags.set(user("down@quewd.com"), Err("unavailable".to_owned()));
    let rollout = FlaggedEventRoutines::new(flags);

    assert!(rollout.enabled_for(&user("on@quewd.com")).await.unwrap());
    assert!(!rollout.enabled_for(&user("off@quewd.com")).await.unwrap());
    assert!(rollout.enabled_for(&user("down@quewd.com")).await.is_err());
}

#[tokio::test]
async fn without_a_flag_source_event_routines_stay_off() {
    let on = user("on@quewd.com");
    assert!(!EventRoutinesOff.enabled_for(&on).await.unwrap());
    let none: Option<FlaggedEventRoutines<FakeFeatureFlags>> = None;
    assert!(!none.enabled_for(&on).await.unwrap());
}

#[tokio::test]
async fn email_labels_follow_posthog_and_default_on_only_where_asked() {
    let mut flags = FakeFeatureFlags::default();
    flags.set(
        user("on@quewd.com"),
        Ok(FlagSnapshot::new([(
            EMAIL_LABELED_FLAG.to_owned(),
            FlagValue::Boolean(true),
        )])),
    );
    flags.set(
        user("off@quewd.com"),
        Ok(FlagSnapshot::new([(
            EMAIL_LABELED_FLAG.to_owned(),
            FlagValue::Boolean(false),
        )])),
    );
    flags.set(user("unset@quewd.com"), Ok(FlagSnapshot::default()));
    let development = FlaggedEventRoutines::new(flags).with_email_labels_without_flag(true);

    assert!(
        development
            .email_labels_enabled_for(&user("on@quewd.com"))
            .await
            .unwrap()
    );
    assert!(
        !development
            .email_labels_enabled_for(&user("off@quewd.com"))
            .await
            .unwrap()
    );
    assert!(
        development
            .email_labels_enabled_for(&user("unset@quewd.com"))
            .await
            .unwrap()
    );

    let mut flags = FakeFeatureFlags::default();
    flags.set(user("unset@quewd.com"), Ok(FlagSnapshot::default()));
    let production = FlaggedEventRoutines::new(flags);
    assert!(
        !production
            .email_labels_enabled_for(&user("unset@quewd.com"))
            .await
            .unwrap()
    );

    assert!(
        !EventRoutinesOff
            .email_labels_enabled_for(&user("on@quewd.com"))
            .await
            .unwrap()
    );
}

#[tokio::test]
async fn sub_routines_follow_their_flag_and_are_on_locally_without_one() {
    let mut flags = FakeFeatureFlags::default();
    flags.set(
        user("off@quewd.com"),
        Ok(FlagSnapshot::new([(
            SUB_ROUTINES_FLAG.to_owned(),
            FlagValue::Boolean(false),
        )])),
    );
    flags.set(user("unset@quewd.com"), Ok(FlagSnapshot::default()));
    flags.set(user("down@quewd.com"), Err("unavailable".to_owned()));
    let local = FlaggedEventRoutines::new(flags).with_sub_routines_without_flag(true);
    assert!(
        !local
            .sub_routines_enabled_for(&user("off@quewd.com"))
            .await
            .unwrap()
    );
    assert!(
        local
            .sub_routines_enabled_for(&user("unset@quewd.com"))
            .await
            .unwrap()
    );
    assert!(
        local
            .sub_routines_enabled_for(&user("down@quewd.com"))
            .await
            .unwrap()
    );
    let mut flags = FakeFeatureFlags::default();
    flags.set(user("unset@quewd.com"), Ok(FlagSnapshot::default()));
    flags.set(user("down@quewd.com"), Err("unavailable".to_owned()));
    let shared = FlaggedEventRoutines::new(flags);
    assert!(
        !shared
            .sub_routines_enabled_for(&user("unset@quewd.com"))
            .await
            .unwrap()
    );
    assert!(
        shared
            .sub_routines_enabled_for(&user("down@quewd.com"))
            .await
            .is_err()
    );
    assert!(
        !EventRoutinesOff
            .sub_routines_enabled_for(&user("unset@quewd.com"))
            .await
            .unwrap()
    );
}
