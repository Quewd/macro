use super::*;
use crate::FlagValue;
use std::sync::atomic::{AtomicUsize, Ordering};

struct Counting {
    calls: AtomicUsize,
    fail: bool,
}

impl FeatureFlags for Counting {
    async fn load(&self, _: &MacroUserIdStr<'_>) -> Result<FlagSnapshot, Report> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        if self.fail {
            return Err(rootcause::report!("provider unreachable"));
        }
        Ok(FlagSnapshot::new([("on".into(), FlagValue::Boolean(true))]))
    }
}

fn user(name: &'static str) -> MacroUserIdStr<'static> {
    MacroUserIdStr::parse_from_str(name).unwrap()
}

fn loader(fail: bool) -> CachedFeatureFlags<Counting> {
    CachedFeatureFlags::new(Counting {
        calls: AtomicUsize::new(0),
        fail,
    })
}

#[tokio::test(start_paused = true)]
async fn a_success_is_reused_per_user_until_it_goes_stale() {
    let flags = loader(false);
    let shared = flags.clone();
    assert!(flags.load(&user("macro|alice@example.com")).await.unwrap().is_enabled("on"));
    assert!(shared.load(&user("macro|alice@example.com")).await.unwrap().is_enabled("on"));
    assert_eq!(flags.inner.calls.load(Ordering::SeqCst), 1);
    flags.load(&user("macro|bob@example.com")).await.unwrap();
    assert_eq!(flags.inner.calls.load(Ordering::SeqCst), 2);
    tokio::time::advance(FRESH_FOR).await;
    flags.load(&user("macro|alice@example.com")).await.unwrap();
    assert_eq!(flags.inner.calls.load(Ordering::SeqCst), 3);
}

#[tokio::test(start_paused = true)]
async fn a_failure_is_answered_as_failed_without_asking_again_for_a_while() {
    let flags = loader(true);
    assert!(flags.load(&user("macro|alice@example.com")).await.is_err());
    assert!(flags.load(&user("macro|alice@example.com")).await.is_err());
    assert_eq!(flags.inner.calls.load(Ordering::SeqCst), 1);
    tokio::time::advance(FAILED_FOR).await;
    assert!(flags.load(&user("macro|alice@example.com")).await.is_err());
    assert_eq!(flags.inner.calls.load(Ordering::SeqCst), 2);
}
