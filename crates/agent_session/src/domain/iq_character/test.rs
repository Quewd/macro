use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::json;

use super::*;
use crate::domain::error::AgentSessionError;

const OWNER: &str = "macro|owner@example.com";

#[derive(Default)]
struct Repo {
    characters: Mutex<HashMap<String, Value>>,
}

impl IqCharacterRepo for Repo {
    async fn user_iq_character(&self, user: &MacroUserIdStr<'static>) -> Result<Option<Value>> {
        Ok(self.characters.lock().unwrap().get(user.as_ref()).cloned())
    }

    async fn set_user_iq_character(
        &self,
        user: &MacroUserIdStr<'static>,
        character: &Value,
    ) -> Result<()> {
        self.characters
            .lock()
            .unwrap()
            .insert(user.as_ref().to_string(), character.clone());
        Ok(())
    }
}

fn user(value: &str) -> MacroUserIdStr<'static> {
    MacroUserIdStr::try_from(value.to_string()).unwrap()
}

fn robot() -> Value {
    json!({ "character": "R", "form": "full", "face": 3, "gear": ["cap"], "animal": "none" })
}

#[tokio::test]
async fn a_user_has_no_character_until_they_pick_one() {
    let service = IqCharacterService::new(Repo::default());
    assert_eq!(service.character(&user(OWNER)).await.unwrap(), None);
}

#[tokio::test]
async fn every_device_reads_the_character_its_owner_picked() {
    let service = IqCharacterService::new(Repo::default());
    assert_eq!(
        service.set_character(&user(OWNER), robot()).await.unwrap(),
        robot()
    );
    assert_eq!(
        service.character(&user(OWNER)).await.unwrap(),
        Some(robot())
    );
    // Another user's character is their own.
    assert_eq!(
        service
            .character(&user("macro|other@example.com"))
            .await
            .unwrap(),
        None
    );

    let head = json!({ "character": "W", "form": "head" });
    service
        .set_character(&user(OWNER), head.clone())
        .await
        .unwrap();
    assert_eq!(service.character(&user(OWNER)).await.unwrap(), Some(head));
}

#[tokio::test]
async fn only_a_small_object_is_kept() {
    let service = IqCharacterService::new(Repo::default());
    for bad in [
        json!("W"),
        json!(["W"]),
        json!(null),
        json!({ "note": "x".repeat(MAX_IQ_CHARACTER_BYTES) }),
    ] {
        assert!(matches!(
            service.set_character(&user(OWNER), bad).await,
            Err(AgentSessionError::InvalidIqCharacter(_))
        ));
    }
    assert_eq!(service.character(&user(OWNER)).await.unwrap(), None);
}
