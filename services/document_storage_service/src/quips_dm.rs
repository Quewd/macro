//! Opens direct messages for quips profiles through the channels service.

use std::sync::Arc;

use channels::domain::{
    models::{GetOrCreateDmRequest, Sender},
    ports::ChannelService,
};
use quewd_user_id::user_id::MacroUserIdStr;
use quips::domain::{models::QuipsError, ports::DirectMessages};

use crate::api::context::DssChannelService;

pub(crate) struct QuipsDirectMessages(pub Arc<DssChannelService>);

fn account(id: &str) -> Result<Sender, QuipsError> {
    let id = MacroUserIdStr::try_from(id.to_string())
        .map_err(|_| QuipsError::Internal("malformed account id".into()))?;
    Ok(Sender::new_from_user(id))
}

impl DirectMessages for QuipsDirectMessages {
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
}
