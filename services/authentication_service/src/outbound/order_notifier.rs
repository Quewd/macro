//! Order notices through the notification ingress: an in-app notification,
//! a push and an email to one person, each opening the order page.

use std::collections::HashSet;
use std::sync::Arc;

use model_entity::EntityType;
use model_notifications::OrderNoticeMetadata;
use notification::domain::models::SendNotificationRequestBuilder;
use notification::domain::service::NotificationIngress;
use quewd_user_id::user_id::QuewdUserIdStr;
use uuid::Uuid;

use crate::service::marketplace_orders::{OrderNotice, OrderNotifier};

#[cfg(test)]
mod test;

/// Order notice ids are derived in this namespace from (order, key,
/// recipient), so a redelivered notice is the same notification. Fixed forever.
const NOTICE_ID_NAMESPACE: Uuid = Uuid::from_u128(0x6f72_6465_722d_6e6f_7469_6365_2d69_6473);

/// [`OrderNotifier`] over the notification ingress.
pub struct IngressOrderNotifier<Ingress> {
    ingress: Arc<Ingress>,
    /// The web app origin order links open (no trailing slash).
    app_origin: String,
}

impl<Ingress> IngressOrderNotifier<Ingress> {
    /// Send through `ingress`; links open under `app_origin`.
    pub fn new(ingress: Arc<Ingress>, app_origin: &str) -> Self {
        Self {
            ingress,
            app_origin: app_origin.trim_end_matches('/').to_owned(),
        }
    }
}

/// The notification one notice becomes.
pub(crate) fn notice_metadata(
    notice: &OrderNotice,
    app_origin: &str,
) -> (Uuid, OrderNoticeMetadata) {
    let key = notice.key.clone();
    let id = Uuid::new_v5(
        &NOTICE_ID_NAMESPACE,
        format!("{}:{key}:{}", notice.order_id, notice.recipient_user_id).as_bytes(),
    );
    (
        id,
        OrderNoticeMetadata {
            order_id: notice.order_id,
            key,
            title: notice.copy.title.clone(),
            body: notice.copy.body.clone(),
            url: format!("{app_origin}{}", notice.path),
        },
    )
}

impl<Ingress: NotificationIngress + 'static> OrderNotifier for IngressOrderNotifier<Ingress> {
    async fn notify(&self, notice: OrderNotice) -> anyhow::Result<()> {
        let recipient = QuewdUserIdStr::try_from(notice.recipient_user_id.clone())
            .map_err(|error| anyhow::anyhow!("not a user id: {error:?}"))?;
        let sender = notice
            .sender_user_id
            .clone()
            .and_then(|sender| QuewdUserIdStr::try_from(sender).ok());
        let (id, metadata) = notice_metadata(&notice, &self.app_origin);
        let request = SendNotificationRequestBuilder {
            notification_entity: EntityType::User
                .with_entity_string(notice.recipient_user_id.clone()),
            secondary_notification_entity: None,
            notification: metadata,
            sender_id: sender,
            recipient_ids: HashSet::from([recipient]),
        }
        .into_request_with_id(id)
        .with_email()
        .with_apns()
        .with_conn_gateway();
        self.ingress
            .send_notification(request)
            .await
            .map_err(|error| anyhow::anyhow!("{error:?}"))?;
        Ok(())
    }
}
