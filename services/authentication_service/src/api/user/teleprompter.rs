//! The owner's teleprompter: the scripts of the orders they have to film.

use axum::{Json, extract::State};
use quewd_authorization::{MacroAuthorizationExtractor, UserOrInternal};

use crate::api::context::{AuthorizationService, TeleprompterType};
use crate::service::marketplace_orders::OrderError;
use crate::service::teleprompter::OrderScripts;

#[cfg(test)]
mod test;

/// List the owner's scripts. Every other account gets an empty answer marked
/// `owner: false`: the app asks on every load, and a refusal there was an error.
#[tracing::instrument(skip_all)]
pub(crate) async fn scripts(
    State(teleprompter): State<TeleprompterType>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
) -> Result<Json<OrderScripts>, OrderError> {
    match teleprompter
        .scripts(user.authorization.user.macro_user_id.as_ref())
        .await
    {
        Err(OrderError::NotFound) => Ok(Json(OrderScripts::not_owner())),
        other => other.map(Json),
    }
}
