use super::*;
use feature_flags::{FlagSnapshot, FlagValue};
use std::sync::atomic::{AtomicUsize, Ordering};

fn user() -> QuewdUserIdStr<'static> {
    QuewdUserIdStr::parse_from_str("macro|user@example.com").unwrap()
}

/// Answers every load with `answer`, counting the loads.
struct CountingFlags {
    answer: Result<bool, String>,
    loads: AtomicUsize,
}

impl CountingFlags {
    fn new(answer: Result<bool, String>) -> Self {
        Self {
            answer,
            loads: AtomicUsize::new(0),
        }
    }
}

impl FeatureFlags for CountingFlags {
    async fn load(&self, _user: &QuewdUserIdStr<'_>) -> Result<FlagSnapshot, rootcause::Report> {
        self.loads.fetch_add(1, Ordering::SeqCst);
        match &self.answer {
            Ok(on) => Ok(FlagSnapshot::new([(
                QUEWD_CONNECT_ENABLED_FLAG_KEY.to_owned(),
                FlagValue::Boolean(*on),
            )])),
            Err(message) => Err(rootcause::report!("{message}")),
        }
    }
}

fn loads(quewd_connect_enabled: &CachedQuewdConnectEnabledFlag<CountingFlags>) -> usize {
    quewd_connect_enabled
        .flags
        .as_ref()
        .unwrap()
        .loads
        .load(Ordering::SeqCst)
}

#[tokio::test]
async fn reads_the_flag_once_per_user_within_the_cache_window() {
    let quewd_connect_enabled =
        CachedQuewdConnectEnabledFlag::new(Some(CountingFlags::new(Ok(true))));

    assert!(quewd_connect_enabled.read(&user()).await.unwrap());
    assert!(quewd_connect_enabled.read(&user()).await.unwrap());
    assert_eq!(loads(&quewd_connect_enabled), 1);
}

#[tokio::test]
async fn a_failed_read_is_an_error_and_is_not_cached() {
    let quewd_connect_enabled =
        CachedQuewdConnectEnabledFlag::new(Some(CountingFlags::new(Err("down".to_owned()))));

    assert!(quewd_connect_enabled.read(&user()).await.is_err());
    assert!(quewd_connect_enabled.read(&user()).await.is_err());
    assert_eq!(loads(&quewd_connect_enabled), 2);
}

#[tokio::test]
async fn a_quewd_connect_off_reads_off() {
    let quewd_connect_enabled =
        CachedQuewdConnectEnabledFlag::new(Some(CountingFlags::new(Ok(false))));

    assert!(!quewd_connect_enabled.read(&user()).await.unwrap());
}

#[tokio::test]
async fn without_a_flag_provider_nobody_is_flagged() {
    let quewd_connect_enabled = CachedQuewdConnectEnabledFlag::<CountingFlags>::new(None);

    assert!(!quewd_connect_enabled.read(&user()).await.unwrap());
}
