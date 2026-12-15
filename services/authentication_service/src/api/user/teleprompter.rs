//! The owner's teleprompter: the scripts of the orders they have to film.

use axum::{Json, extract::State};
use quewd_authorization::{MacroAuthorizationExtractor, UserOrInternal};
use serde::Serialize;

use crate::api::context::{AuthorizationService, TeleprompterType};
use crate::service::marketplace_orders::OrderError;
use crate::service::teleprompter::OrderScript;

#[cfg(test)]
mod test;

/// The scripts to film.
#[derive(Debug, Serialize)]
pub struct ScriptList {
    /// Soonest due first.
    pub scripts: Vec<OrderScript>,
}

/// List the owner's scripts; 404 for everyone else.
#[tracing::instrument(skip_all)]
pub(crate) async fn scripts(
    State(teleprompter): State<TeleprompterType>,
    user: MacroAuthorizationExtractor<AuthorizationService, UserOrInternal>,
) -> Result<Json<ScriptList>, OrderError> {
    let scripts = teleprompter
        .scripts(user.authorization.user.macro_user_id.as_ref())
        .await?;
    Ok(Json(ScriptList { scripts }))
}
