//! Opens direct messages for quips profiles through the channels service.

use std::sync::Arc;

use channels::domain::{
    models::{GetOrCreateDmRequest, Sender},
    ports::ChannelService,
};
use quewd_user_id::user_id::QuewdUserIdStr;
use quips::domain::{
    models::{QuipsError, ReportNotice, StoredFile},
    ports::DirectMessages,
};
use static_file_service_client::StaticFileServiceClient;

use crate::api::context::DssChannelService;

pub(crate) struct QuipsDirectMessages(
    pub Arc<DssChannelService>,
    pub StaticFileServiceClient,
    pub ses_client::SesClient,
);

fn account(id: &str) -> Result<Sender, QuipsError> {
    let id = QuewdUserIdStr::try_from(id.to_string())
        .map_err(|_| QuipsError::Internal("malformed account id".into()))?;
    Ok(Sender::new_from_user(id))
}

impl DirectMessages for QuipsDirectMessages {
    async fn file(&self, id: &str) -> Result<Option<StoredFile>, QuipsError> {
        let found = self
            .1
            .get_file_metadata(id)
            .await
            .map_err(|error| QuipsError::Internal(error.into()))?;
        Ok(found.map(|file| StoredFile {
            owner_id: file.owner_id,
            content_type: file.content_type,
            uploaded: file.is_uploaded,
        }))
    }

    async fn open(&self, from: &str, to: &str) -> Result<String, QuipsError> {
        let request = GetOrCreateDmRequest {
            recipient_id: account(to)?,
        };
        self.0
            .get_or_create_dm(account(from)?, request)
            .await
            .map(|channel| channel.channel_id)
            .map_err(|error| QuipsError::Internal(error.to_string().into()))
    }

    async fn report_filed(&self, notice: &ReportNotice) {
        quips::outbound::report_mail::send_report(&self.2, notice).await;
    }
}
