use super::*;
use crate::{
    domain::models::{Notification, SendNotificationRequestBuilder, TaggedContent},
    outbound::repository::NotificationDbOps,
};
use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use quewd_user_id::user_id::QuewdUserIdStr;
use model_entity::EntityType;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Serialize, Deserialize)]
struct PendingAccess;
impl Notification for PendingAccess {
    const TYPE_NAME: &'static str = "entity_access_requested";
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn withdrawal_prevents_delayed_notification_creation(pool: PgPool) {
    let id = Uuid::new_v4();
    let withdrawal = PgNotificationWithdrawal(pool.clone());
    withdrawal.withdraw(id).await.unwrap();
    withdrawal.withdraw(id).await.unwrap();
    let request = SendNotificationRequestBuilder {
        notification_entity: EntityType::Document.with_entity_str("document"),
        secondary_notification_entity: None,
        sender_id: None,
        recipient_ids: HashSet::from([QuewdUserIdStr::try_from("macro|owner@test.example.com").unwrap()]),
        notification: TaggedContent::new(PendingAccess),
    };
    assert!(
        pool.create_notification(request, id, "access_requests", None)
            .await
            .unwrap()
            .is_none()
    );
}
