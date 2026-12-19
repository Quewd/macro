use std::collections::HashMap;
use std::sync::Mutex;

use entity_access::domain::models::{Entity, EntityPermission, EntityType};
use models_permissions::share_permission::access_level::AccessLevel;

use super::*;

const OWNER: &str = "macro|owner@example.com";

#[derive(Default)]
struct Repo {
    threads: Mutex<HashMap<String, AgentSessionId>>,
}

impl QThreadRepo for Repo {
    async fn user_q_thread(
        &self,
        user: &QuewdUserIdStr<'static>,
    ) -> Result<Option<AgentSessionId>> {
        Ok(self.threads.lock().unwrap().get(user.as_ref()).copied())
    }

    async fn set_user_q_thread(
        &self,
        user: &QuewdUserIdStr<'static>,
        session: AgentSessionId,
    ) -> Result<()> {
        self.threads
            .lock()
            .unwrap()
            .insert(user.as_ref().to_string(), session);
        Ok(())
    }
}

fn user(value: &str) -> QuewdUserIdStr<'static> {
    QuewdUserIdStr::try_from(value.to_string()).unwrap()
}

fn owner_access(
    id: String,
    entity_type: EntityType,
    owner: &str,
) -> EntityAccessReceipt<OwnerAccessLevel> {
    EntityAccessReceipt::try_new_authenticated_user(
        user(owner),
        Entity {
            entity_type,
            entity_id: id,
        },
        EntityPermission::AccessLevel {
            access_level: AccessLevel::Owner,
        },
    )
    .unwrap()
}

#[tokio::test]
async fn a_user_has_no_q_thread_until_one_is_set() {
    let service = QThreadService::new(Repo::default());
    assert_eq!(service.thread(&user(OWNER)).await.unwrap(), None);
}

#[tokio::test]
async fn every_device_reads_the_thread_its_owner_set() {
    let service = QThreadService::new(Repo::default());
    let first = AgentSessionId::new();
    let set = service
        .set_thread(&owner_access(
            first.to_string(),
            EntityType::AgentSession,
            OWNER,
        ))
        .await
        .unwrap();
    assert_eq!(set, first);
    assert_eq!(service.thread(&user(OWNER)).await.unwrap(), Some(first));
    // Another user's thread is their own.
    assert_eq!(
        service
            .thread(&user("macro|other@example.com"))
            .await
            .unwrap(),
        None
    );

    let replacement = AgentSessionId::new();
    service
        .set_thread(&owner_access(
            replacement.to_string(),
            EntityType::AgentSession,
            OWNER,
        ))
        .await
        .unwrap();
    assert_eq!(
        service.thread(&user(OWNER)).await.unwrap(),
        Some(replacement)
    );
}

#[tokio::test]
async fn only_an_agent_session_can_be_a_q_thread() {
    let service = QThreadService::new(Repo::default());
    let result = service
        .set_thread(&owner_access(
            AgentSessionId::new().to_string(),
            EntityType::Document,
            OWNER,
        ))
        .await;
    assert!(matches!(result, Err(AgentSessionError::Forbidden)));
    assert_eq!(service.thread(&user(OWNER)).await.unwrap(), None);
}
