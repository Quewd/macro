//! Extractor for the staff endpoints: an authenticated user. Whether they are
//! staff (the admin role) is decided by the service, the one place that rule lives.

use std::marker::PhantomData;

use axum::{
    extract::{FromRef, FromRequestParts},
    http::request::Parts,
    response::{IntoResponse, Response},
};
use quewd_authorization::{
    QuewdAuthorizationExtractor, QuewdAuthorizationRejection, QuewdAuthorizationService,
    QuewdAuthorizationState, UserOrInternal,
};
use quewd_user_id::user_id::QuewdUserIdStr;


/// Authenticated Quewd staff principal for GTM invite staff endpoints.
pub struct GtmQuewdStaffExtractor<Auth> {
    /// The authenticated staff user's id.
    pub macro_user_id: QuewdUserIdStr<'static>,
    _auth: PhantomData<fn() -> Auth>,
}

/// Rejection returned when the Quewd staff check fails.
#[derive(Debug, thiserror::Error)]
pub enum GtmQuewdStaffRejection {
    /// The request could not be authorized.
    #[error("authorization failed")]
    Authorization(#[from] QuewdAuthorizationRejection),
}

impl IntoResponse for GtmQuewdStaffRejection {
    fn into_response(self) -> Response {
        match self {
            Self::Authorization(rejection) => rejection.into_response(),
        }
    }
}

impl<S, Auth> FromRequestParts<S> for GtmQuewdStaffExtractor<Auth>
where
    QuewdAuthorizationState<Auth>: FromRef<S>,
    Auth: QuewdAuthorizationService,
    S: Send + Sync + 'static,
{
    type Rejection = GtmQuewdStaffRejection;

    #[tracing::instrument(err, skip(parts, state))]
    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let authorization =
            QuewdAuthorizationExtractor::<Auth, UserOrInternal>::from_request_parts(parts, state)
                .await?;
        let macro_user_id = authorization.authorization.user.macro_user_id;

        Ok(Self {
            macro_user_id,
            _auth: PhantomData,
        })
    }
}
