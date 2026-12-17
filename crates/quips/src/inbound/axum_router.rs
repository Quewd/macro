//! HTTP routes for quips.

use std::sync::Arc;

use axum::{
    Json, Router,
    extract::{FromRef, Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, put},
};
use quewd_authorization::{
    MacroAuthorizationExtractor, MacroAuthorizationService, MacroAuthorizationState, UserOrInternal,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::domain::{
    models::{
        Conversation, FeedTab, Profile, ProfileUpdate, Quip, QuipPage, QuipThread, QuipsError,
    },
    ports::{DirectMessages, QuipsRepo},
    service::QuipsService,
};

/// Router state.
pub struct QuipsRouterState<R, Auth, D> {
    service: Arc<QuipsService<R>>,
    messages: Arc<D>,
    authorization_state: MacroAuthorizationState<Auth>,
}

impl<R, Auth, D> Clone for QuipsRouterState<R, Auth, D> {
    fn clone(&self) -> Self {
        Self {
            service: self.service.clone(),
            messages: self.messages.clone(),
            authorization_state: self.authorization_state.clone(),
        }
    }
}

impl<R: QuipsRepo, Auth, D: DirectMessages> QuipsRouterState<R, Auth, D> {
    /// Build the state.
    pub fn new(repo: R, messages: D, authorization_state: MacroAuthorizationState<Auth>) -> Self {
        Self {
            service: Arc::new(QuipsService::new(repo)),
            messages: Arc::new(messages),
            authorization_state,
        }
    }
}

impl<R, Auth, D> FromRef<QuipsRouterState<R, Auth, D>> for MacroAuthorizationState<Auth> {
    fn from_ref(state: &QuipsRouterState<R, Auth, D>) -> Self {
        state.authorization_state.clone()
    }
}

impl IntoResponse for QuipsError {
    fn into_response(self) -> Response {
        let status = match &self {
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::Invalid(_) => StatusCode::BAD_REQUEST,
            Self::HandleTaken => StatusCode::CONFLICT,
            Self::Internal(error) => {
                tracing::error!(error = %error, "quips request failed");
                StatusCode::INTERNAL_SERVER_ERROR
            }
        };
        (
            status,
            Json(serde_json::json!({ "message": self.to_string() })),
        )
            .into_response()
    }
}

/// An account the caller already holds the id of.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountRef {
    /// Account id. Sent in the body so it never lands in an address or a log.
    pub user_id: String,
}

/// Which page of a thread's replies.
#[derive(Debug, Default, Deserialize)]
pub struct RepliesQuery {
    /// Replies after this id.
    pub after: Option<Uuid>,
}

/// Which page of the feed.
#[derive(Debug, Default, Deserialize)]
pub struct FeedQuery {
    #[serde(default)]
    tab: FeedTab,
    before: Option<Uuid>,
}

/// Which page of a person's quips.
#[derive(Debug, Default, Deserialize)]
pub struct PageQuery {
    before: Option<Uuid>,
}

/// A new quip.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewQuip {
    body: String,
    parent_id: Option<Uuid>,
}

type User<Auth> = MacroAuthorizationExtractor<Auth, UserOrInternal>;
type Ctx<R, Auth, D> = State<QuipsRouterState<R, Auth, D>>;

/// Who is calling.
macro_rules! me {
    ($user:ident) => {
        $user.authorization.user.macro_user_id.as_ref()
    };
}

/// The quips router, mounted at `/quips`. Every route needs a signed-in user.
pub fn quips_router<R, Auth, D, T>(state: QuipsRouterState<R, Auth, D>) -> Router<T>
where
    R: QuipsRepo,
    Auth: MacroAuthorizationService,
    D: DirectMessages,
    T: Send + Sync + 'static,
{
    Router::new()
        .route("/", get(feed::<R, Auth, D>).post(post::<R, Auth, D>))
        .route(
            "/{id}",
            get(thread::<R, Auth, D>).delete(remove::<R, Auth, D>),
        )
        .route(
            "/{id}/like",
            put(like::<R, Auth, D>).delete(unlike::<R, Auth, D>),
        )
        .route(
            "/profiles/me",
            get(my_profile::<R, Auth, D>).patch(update_profile::<R, Auth, D>),
        )
        .route("/profiles/{who}", get(profile::<R, Auth, D>))
        .route(
            "/profiles/{who}/message",
            axum::routing::post(message::<R, Auth, D>),
        )
        .route("/lookup", axum::routing::post(lookup::<R, Auth, D>))
        .route("/profiles/{who}/quips", get(profile_quips::<R, Auth, D>))
        .route(
            "/profiles/{who}/follow",
            put(follow::<R, Auth, D>).delete(unfollow::<R, Auth, D>),
        )
        .with_state(state)
}

async fn feed<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Query(query): Query<FeedQuery>,
) -> Result<Json<QuipPage>, QuipsError> {
    Ok(Json(
        state
            .service
            .feed(me!(user), query.tab, query.before)
            .await?,
    ))
}

async fn post<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Json(new): Json<NewQuip>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(
        state
            .service
            .post(me!(user), &new.body, new.parent_id)
            .await?,
    ))
}

async fn thread<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
    Query(query): Query<RepliesQuery>,
) -> Result<Json<QuipThread>, QuipsError> {
    Ok(Json(
        state.service.thread(me!(user), id, query.after).await?,
    ))
}

async fn remove<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, QuipsError> {
    state.service.delete(me!(user), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn like<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(state.service.like(me!(user), id, true).await?))
}

async fn unlike<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(state.service.like(me!(user), id, false).await?))
}

async fn my_profile<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.profile(me!(user), "me").await?))
}

async fn message<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Conversation>, QuipsError> {
    let profile = state.service.profile(me!(user), &who).await?;
    if profile.is_me {
        return Err(QuipsError::Invalid(
            "there is no conversation with yourself",
        ));
    }
    let channel_id = state.messages.open(me!(user), &profile.user_id).await?;
    Ok(Json(Conversation { channel_id }))
}

async fn lookup<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Json(account): Json<AccountRef>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(
        state.service.lookup(me!(user), &account.user_id).await?,
    ))
}

async fn update_profile<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Json(update): Json<ProfileUpdate>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.update_profile(me!(user), update).await?))
}

async fn profile<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.profile(me!(user), &who).await?))
}

async fn profile_quips<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
    Query(query): Query<PageQuery>,
) -> Result<Json<QuipPage>, QuipsError> {
    Ok(Json(
        state
            .service
            .profile_quips(me!(user), &who, query.before)
            .await?,
    ))
}

async fn follow<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.follow(me!(user), &who, true).await?))
}

async fn unfollow<R: QuipsRepo, Auth: MacroAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.follow(me!(user), &who, false).await?))
}
