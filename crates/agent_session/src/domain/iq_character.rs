//! Each user's iQ character: how the built-in assistant looks for them.
//!
//! The web app owns the shape (character, form, face, gear, animal) and reads
//! it defensively; the server keeps one small JSON object per user so the
//! choice follows them to every device.

use quewd_user_id::user_id::QuewdUserIdStr;
use serde_json::Value;

use super::error::{AgentSessionError, Result};

#[cfg(test)]
mod test;

/// The largest character object kept, in bytes of JSON.
pub const MAX_IQ_CHARACTER_BYTES: usize = 2048;

/// Storage for each user's iQ character.
pub trait IqCharacterRepo: Send + Sync + 'static {
    /// The user's character, or `None` before they pick one.
    fn user_iq_character(
        &self,
        user: &QuewdUserIdStr<'static>,
    ) -> impl Future<Output = Result<Option<Value>>> + Send;

    /// Save `character` as the user's, replacing any earlier one.
    fn set_user_iq_character(
        &self,
        user: &QuewdUserIdStr<'static>,
        character: &Value,
    ) -> impl Future<Output = Result<()>> + Send;
}

/// Reading and saving the caller's iQ character.
pub trait IqCharacter: Send + Sync + 'static {
    /// The caller's character, or `None` before they pick one.
    fn character(
        &self,
        user: &QuewdUserIdStr<'static>,
    ) -> impl Future<Output = Result<Option<Value>>> + Send;

    /// Save the caller's character. The character now saved.
    fn set_character(
        &self,
        user: &QuewdUserIdStr<'static>,
        character: Value,
    ) -> impl Future<Output = Result<Value>> + Send;
}

/// The iQ character over its store.
pub struct IqCharacterService<R> {
    repo: R,
}

impl<R> IqCharacterService<R> {
    /// Build the service over the store.
    pub fn new(repo: R) -> Self {
        Self { repo }
    }
}

impl<R: IqCharacterRepo> IqCharacter for IqCharacterService<R> {
    async fn character(&self, user: &QuewdUserIdStr<'static>) -> Result<Option<Value>> {
        self.repo.user_iq_character(user).await
    }

    async fn set_character(
        &self,
        user: &QuewdUserIdStr<'static>,
        character: Value,
    ) -> Result<Value> {
        if !character.is_object() {
            return Err(AgentSessionError::InvalidIqCharacter(
                "the character must be a JSON object",
            ));
        }
        if character.to_string().len() > MAX_IQ_CHARACTER_BYTES {
            return Err(AgentSessionError::InvalidIqCharacter(
                "the character must be at most 2 KB",
            ));
        }
        self.repo.set_user_iq_character(user, &character).await?;
        Ok(character)
    }
}
