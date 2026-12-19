//! SQS-backed adapter for the
//! [`crate::domain::crm_enqueuer::CrmEnqueuer`] port.
//!
//! Publishes `BackfillOperation::PopulateCrmForUser` /
//! `BackfillOperation::DepopulateCrmForUser` messages onto the email
//! backfill queue (the same queue `email_service` consumes from for its
//! backfill worker). This is the only file in the teams crate that
//! depends on `models_email` — the port itself speaks in domain types
//! only, so consumers that don't need SQS enqueueing (tests, callers
//! using a no-op) never pull `models_email` in.

use crate::domain::crm_enqueuer::CrmEnqueuer;
use quewd_user_id::{cowlike::CowLike, user_id::QuewdUserIdStr};
use models_email::email::service::backfill::{
    BackfillOperation, BackfillPubsubMessage, DepopulateCrmForUserPayload,
    PopulateCrmForUserPayload,
};

/// SQS adapter for [`CrmEnqueuer`]. Wraps a `sqs_client::SQS` that must
/// have been built with `.email_backfill_queue(...)` set.
#[derive(Clone, Debug)]
pub struct SqsCrmEnqueuer {
    /// The underlying SQS client. Expected to have `email_backfill_queue`
    /// configured.
    sqs: sqs_client::SQS,
}

impl SqsCrmEnqueuer {
    /// Creates a new SqsCrmEnqueuer over the given SQS client.
    pub fn new(sqs: sqs_client::SQS) -> Self {
        Self { sqs }
    }
}

impl CrmEnqueuer for SqsCrmEnqueuer {
    type Err = anyhow::Error;

    #[tracing::instrument(skip(self, macro_id), err)]
    async fn enqueue_populate_crm_for_user(
        &self,
        macro_id: &QuewdUserIdStr<'_>,
    ) -> Result<(), Self::Err> {
        // The payload owns the macro_id with a 'static lifetime — clone
        // into an owned `QuewdUserIdStr<'static>` so it can be serialized
        // and shipped through SQS.
        let quewd_id_owned: QuewdUserIdStr<'static> = macro_id.clone().into_owned();

        let message = BackfillPubsubMessage {
            backfill_operation: BackfillOperation::PopulateCrmForUser(PopulateCrmForUserPayload {
                macro_id: quewd_id_owned,
            }),
        };

        self.sqs.enqueue_email_backfill_message(message).await
    }

    #[tracing::instrument(skip(self), err)]
    async fn enqueue_depopulate_crm_for_user(
        &self,
        team_id: &uuid::Uuid,
        macro_id: &QuewdUserIdStr<'_>,
    ) -> Result<(), Self::Err> {
        let quewd_id_owned: QuewdUserIdStr<'static> = macro_id.clone().into_owned();

        let message = BackfillPubsubMessage {
            backfill_operation: BackfillOperation::DepopulateCrmForUser(
                DepopulateCrmForUserPayload {
                    macro_id: quewd_id_owned,
                    team_id: *team_id,
                },
            ),
        };

        self.sqs.enqueue_email_backfill_message(message).await
    }
}
