use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use quewd_user_id::user_id::MacroUserIdStr;

use super::VoiceVocabularyServiceImpl;
use crate::domain::models::{
    MAX_DICTIONARY_BYTES, MAX_SNIPPETS_BYTES, VoiceVocabulary, VoiceVocabularyError,
};
use crate::domain::ports::{VoiceVocabularyRepo, VoiceVocabularyService};

const USER: &str = "macro|user@quewd.com";
const MISSING_USER: &str = "macro|missing@quewd.com";

fn user(id: &str) -> MacroUserIdStr<'_> {
    MacroUserIdStr::parse_from_str(id).expect("valid user id")
}

#[derive(Debug, thiserror::Error)]
#[error("fake voice vocabulary repository error")]
struct FakeRepoError;

#[derive(Clone, Default)]
struct FakeRepo {
    rows: Arc<Mutex<HashMap<String, Option<VoiceVocabulary>>>>,
    fail: bool,
}

impl FakeRepo {
    fn with_user(id: &str) -> Self {
        let repo = Self::default();
        repo.rows.lock().expect("lock").insert(id.to_string(), None);
        repo
    }
}

impl VoiceVocabularyRepo for FakeRepo {
    type Err = FakeRepoError;

    async fn get(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> Result<Option<Option<VoiceVocabulary>>, Self::Err> {
        if self.fail {
            return Err(FakeRepoError);
        }
        Ok(self.rows.lock().expect("lock").get(user_id.as_ref()).cloned())
    }

    async fn set(
        &self,
        user_id: &MacroUserIdStr<'_>,
        vocabulary: &VoiceVocabulary,
    ) -> Result<bool, Self::Err> {
        if self.fail {
            return Err(FakeRepoError);
        }
        let mut rows = self.rows.lock().expect("lock");
        match rows.get_mut(user_id.as_ref()) {
            Some(row) => {
                *row = Some(vocabulary.clone());
                Ok(true)
            }
            None => Ok(false),
        }
    }
}

fn words(dictionary: &str, snippets: &str) -> VoiceVocabulary {
    VoiceVocabulary {
        dictionary: dictionary.into(),
        snippets: snippets.into(),
    }
}

#[tokio::test]
async fn a_new_user_has_an_empty_vocabulary() {
    let service = VoiceVocabularyServiceImpl::new(FakeRepo::with_user(USER));
    assert_eq!(service.get(&user(USER)).await.unwrap(), VoiceVocabulary::default());
}

#[tokio::test]
async fn saved_words_come_back() {
    let service = VoiceVocabularyServiceImpl::new(FakeRepo::with_user(USER));
    let saved = words("Quewd\nKubernetes", "my email => me@example.com");
    service.set(&user(USER), saved.clone()).await.unwrap();
    assert_eq!(service.get(&user(USER)).await.unwrap(), saved);
}

#[tokio::test]
async fn too_long_text_is_refused_without_storing() {
    let service = VoiceVocabularyServiceImpl::new(FakeRepo::with_user(USER));
    let long_dictionary = words(&"a".repeat(MAX_DICTIONARY_BYTES + 1), "");
    assert!(matches!(
        service.set(&user(USER), long_dictionary).await,
        Err(VoiceVocabularyError::TooLong)
    ));
    let long_snippets = words("", &"a".repeat(MAX_SNIPPETS_BYTES + 1));
    assert!(matches!(
        service.set(&user(USER), long_snippets).await,
        Err(VoiceVocabularyError::TooLong)
    ));
    assert_eq!(service.get(&user(USER)).await.unwrap(), VoiceVocabulary::default());
}

#[tokio::test]
async fn a_missing_user_is_not_found() {
    let service = VoiceVocabularyServiceImpl::new(FakeRepo::default());
    assert!(matches!(
        service.get(&user(MISSING_USER)).await,
        Err(VoiceVocabularyError::UserNotFound)
    ));
    assert!(matches!(
        service.set(&user(MISSING_USER), words("a", "")).await,
        Err(VoiceVocabularyError::UserNotFound)
    ));
}

#[tokio::test]
async fn repository_failures_are_internal_errors() {
    let service = VoiceVocabularyServiceImpl::new(FakeRepo {
        fail: true,
        ..FakeRepo::default()
    });
    assert!(matches!(
        service.get(&user(USER)).await,
        Err(VoiceVocabularyError::Internal(_))
    ));
}
