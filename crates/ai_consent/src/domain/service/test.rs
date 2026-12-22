use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use chrono::{TimeZone, Utc};
use quewd_user_id::user_id::QuewdUserIdStr;

use super::AiConsentServiceImpl;
use crate::domain::models::{AiConsent, AiConsentError};
use crate::domain::ports::{AiConsentRepo, AiConsentService};

const USER: &str = "macro|user@quewd.com";
const MISSING_USER: &str = "macro|missing@quewd.com";

fn user(id: &str) -> QuewdUserIdStr<'_> {
    QuewdUserIdStr::parse_from_str(id).expect("valid user id")
}

#[derive(Debug, thiserror::Error)]
#[error("fake AI consent repository error")]
struct FakeRepoError;

#[derive(Clone, Default)]
struct FakeRepo {
    rows: Arc<Mutex<HashMap<String, AiConsent>>>,
    fail: bool,
}

impl FakeRepo {
    fn with_user(id: &str) -> Self {
        let repo = Self::default();
        repo.rows
            .lock()
            .expect("lock")
            .insert(id.to_string(), AiConsent::default());
        repo
    }
}

impl AiConsentRepo for FakeRepo {
    type Err = FakeRepoError;

    async fn get(&self, user_id: &QuewdUserIdStr<'_>) -> Result<Option<AiConsent>, Self::Err> {
        if self.fail {
            return Err(FakeRepoError);
        }
        Ok(self.rows.lock().expect("lock").get(user_id.as_ref()).cloned())
    }

    async fn agree(
        &self,
        user_id: &QuewdUserIdStr<'_>,
        version: i32,
    ) -> Result<Option<AiConsent>, Self::Err> {
        if self.fail {
            return Err(FakeRepoError);
        }
        let mut rows = self.rows.lock().expect("lock");
        Ok(rows.get_mut(user_id.as_ref()).map(|row| {
            *row = AiConsent {
                version: Some(version),
                accepted_at: Some(Utc.with_ymd_and_hms(2026, 12, 21, 12, 0, 0).unwrap()),
            };
            row.clone()
        }))
    }
}

#[tokio::test]
async fn a_new_user_has_not_agreed() {
    let service = AiConsentServiceImpl::new(FakeRepo::with_user(USER));
    assert_eq!(service.get(&user(USER)).await.unwrap(), AiConsent::default());
}

#[tokio::test]
async fn an_agreement_is_kept_with_its_version() {
    let service = AiConsentServiceImpl::new(FakeRepo::with_user(USER));
    let stored = service.agree(&user(USER), 2).await.unwrap();
    assert_eq!(stored.version, Some(2));
    assert!(stored.accepted_at.is_some());
    assert_eq!(service.get(&user(USER)).await.unwrap(), stored);
}

#[tokio::test]
async fn a_version_below_one_is_refused_without_storing() {
    let service = AiConsentServiceImpl::new(FakeRepo::with_user(USER));
    for version in [0, -1] {
        assert!(matches!(
            service.agree(&user(USER), version).await,
            Err(AiConsentError::InvalidVersion)
        ));
    }
    assert_eq!(service.get(&user(USER)).await.unwrap(), AiConsent::default());
}

#[tokio::test]
async fn a_missing_user_is_not_found() {
    let service = AiConsentServiceImpl::new(FakeRepo::default());
    assert!(matches!(
        service.get(&user(MISSING_USER)).await,
        Err(AiConsentError::UserNotFound)
    ));
    assert!(matches!(
        service.agree(&user(MISSING_USER), 1).await,
        Err(AiConsentError::UserNotFound)
    ));
}

#[tokio::test]
async fn repository_failures_are_internal_errors() {
    let service = AiConsentServiceImpl::new(FakeRepo {
        fail: true,
        ..FakeRepo::default()
    });
    assert!(matches!(
        service.get(&user(USER)).await,
        Err(AiConsentError::Internal(_))
    ));
    assert!(matches!(
        service.agree(&user(USER), 1).await,
        Err(AiConsentError::Internal(_))
    ));
}
