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
    QuewdAuthorizationExtractor, QuewdAuthorizationService, QuewdAuthorizationState, UserOrInternal,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::domain::{
    models::{
        Conversation, Discover, FeedTab, FeedTopicState, NewQuip, NotificationPage, Profile,
        ProfileTab, ProfileUpdate, Quip, QuipPage, QuipThread, QuipsError, ReportEntry,
        SearchResults, SourceRequest,
    },
    ports::{DirectMessages, QuipsRepo},
    service::{FeedPosition, QuipsService},
};

/// Router state.
pub struct QuipsRouterState<R, Auth, D> {
    service: Arc<QuipsService<R>>,
    messages: Arc<D>,
    authorization_state: QuewdAuthorizationState<Auth>,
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
    /// Build the state, with source feeds off.
    pub fn new(repo: R, messages: D, authorization_state: QuewdAuthorizationState<Auth>) -> Self {
        Self::with_source_feeds(repo, messages, authorization_state, false)
    }

    /// Build the state with source feeds on or off (the switch).
    pub fn with_source_feeds(
        repo: R,
        messages: D,
        authorization_state: QuewdAuthorizationState<Auth>,
        sources_on: bool,
    ) -> Self {
        Self {
            service: Arc::new(QuipsService::with_source_feeds(repo, sources_on)),
            messages: Arc::new(messages),
            authorization_state,
        }
    }
}

impl<R, Auth, D> FromRef<QuipsRouterState<R, Auth, D>> for QuewdAuthorizationState<Auth> {
    fn from_ref(state: &QuipsRouterState<R, Auth, D>) -> Self {
        state.authorization_state.clone()
    }
}

impl IntoResponse for QuipsError {
    fn into_response(self) -> Response {
        let status = match &self {
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::Invalid(_) => StatusCode::BAD_REQUEST,
            Self::HandleTaken => StatusCode::CONFLICT,
            Self::TooMany => StatusCode::TOO_MANY_REQUESTS,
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
    /// Source-feed quips older than this.
    #[serde(rename = "sourceBefore")]
    source_before: Option<Uuid>,
    /// No people's quips are left.
    #[serde(default, rename = "peopleDone")]
    people_done: bool,
}

/// Which page.
#[derive(Debug, Default, Deserialize)]
pub struct PageQuery {
    before: Option<Uuid>,
}

/// Which page of a person's quips.
#[derive(Debug, Default, Deserialize)]
pub struct ProfileQuery {
    #[serde(default)]
    tab: ProfileTab,
    before: Option<Uuid>,
}

/// A search.
#[derive(Debug, Default, Deserialize)]
pub struct SearchQuery {
    #[serde(default)]
    q: String,
    before: Option<Uuid>,
}

/// A report.
#[derive(Debug, Default, Deserialize)]
pub struct ReportBody {
    #[serde(default)]
    reason: String,
}

type User<Auth> = QuewdAuthorizationExtractor<Auth, UserOrInternal>;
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
    Auth: QuewdAuthorizationService,
    D: DirectMessages,
    T: Send + Sync + 'static,
{
    Router::new()
        .route("/", get(feed::<R, Auth, D>).post(post::<R, Auth, D>))
        .route("/search", get(search::<R, Auth, D>))
        .route("/reports", get(reports::<R, Auth, D>))
        .route("/discover", get(discover::<R, Auth, D>))
        .route("/feeds", get(source_topics::<R, Auth, D>))
        .route(
            "/feeds/{topic}",
            put(topic_on::<R, Auth, D>).delete(topic_off::<R, Auth, D>),
        )
        .route(
            "/profiles/{who}/source-request",
            axum::routing::post(source_request::<R, Auth, D>),
        )
        .route("/tags/{tag}", get(tag::<R, Auth, D>))
        .route(
            "/notifications",
            get(notifications::<R, Auth, D>).delete(mark_read::<R, Auth, D>),
        )
        .route("/notifications/unread", get(unread::<R, Auth, D>))
        .route(
            "/{id}/repost",
            put(repost::<R, Auth, D>).delete(unrepost::<R, Auth, D>),
        )
        .route("/{id}/report", axum::routing::post(report::<R, Auth, D>))
        .route(
            "/profiles/{who}/mute",
            put(mute::<R, Auth, D>).delete(unmute::<R, Auth, D>),
        )
        .route(
            "/profiles/{who}/block",
            put(block::<R, Auth, D>).delete(unblock::<R, Auth, D>),
        )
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

async fn feed<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Query(query): Query<FeedQuery>,
) -> Result<Json<QuipPage>, QuipsError> {
    Ok(Json(
        state
            .service
            .feed_at(
                me!(user),
                query.tab,
                FeedPosition {
                    before: query.before,
                    source_before: query.source_before,
                    people_done: query.people_done,
                },
            )
            .await?,
    ))
}

async fn source_topics<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
) -> Result<Json<Vec<FeedTopicState>>, QuipsError> {
    Ok(Json(state.service.source_topics(me!(user)).await?))
}

async fn topic_on<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(topic): Path<String>,
) -> Result<Json<Vec<FeedTopicState>>, QuipsError> {
    Ok(Json(
        state
            .service
            .set_source_topic(me!(user), &topic, true)
            .await?,
    ))
}

async fn topic_off<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(topic): Path<String>,
) -> Result<Json<Vec<FeedTopicState>>, QuipsError> {
    Ok(Json(
        state
            .service
            .set_source_topic(me!(user), &topic, false)
            .await?,
    ))
}

async fn source_request<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
    Json(request): Json<SourceRequest>,
) -> Result<StatusCode, QuipsError> {
    state
        .service
        .source_request(me!(user), &who, request)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn post<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Json(new): Json<NewQuip>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(
        state
            .service
            .post(me!(user), new, state.messages.as_ref())
            .await?,
    ))
}

async fn thread<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
    Query(query): Query<RepliesQuery>,
) -> Result<Json<QuipThread>, QuipsError> {
    Ok(Json(
        state.service.thread(me!(user), id, query.after).await?,
    ))
}

async fn remove<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, QuipsError> {
    state.service.delete(me!(user), id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn like<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(state.service.like(me!(user), id, true).await?))
}

async fn unlike<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(state.service.like(me!(user), id, false).await?))
}

async fn my_profile<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.profile(me!(user), "me").await?))
}

async fn message<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Conversation>, QuipsError> {
    let channel_id = state
        .service
        .message(me!(user), &who, state.messages.as_ref())
        .await?;
    Ok(Json(Conversation { channel_id }))
}

async fn lookup<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Json(account): Json<AccountRef>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(
        state.service.lookup(me!(user), &account.user_id).await?,
    ))
}

async fn update_profile<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Json(update): Json<ProfileUpdate>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(
        state
            .service
            .update_profile(me!(user), update, state.messages.as_ref())
            .await?,
    ))
}

async fn profile<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.profile(me!(user), &who).await?))
}

async fn profile_quips<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
    Query(query): Query<ProfileQuery>,
) -> Result<Json<QuipPage>, QuipsError> {
    Ok(Json(
        state
            .service
            .profile_quips(me!(user), &who, query.tab, query.before)
            .await?,
    ))
}

async fn follow<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.follow(me!(user), &who, true).await?))
}

async fn unfollow<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.follow(me!(user), &who, false).await?))
}

async fn repost<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(state.service.repost(me!(user), id, true).await?))
}

async fn unrepost<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
) -> Result<Json<Quip>, QuipsError> {
    Ok(Json(state.service.repost(me!(user), id, false).await?))
}

async fn report<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(id): Path<Uuid>,
    Json(body): Json<ReportBody>,
) -> Result<StatusCode, QuipsError> {
    let notice = state.service.report(me!(user), id, &body.reason).await?;
    state.messages.report_filed(&notice).await;
    Ok(StatusCode::NO_CONTENT)
}

async fn reports<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
) -> Result<Json<Vec<ReportEntry>>, QuipsError> {
    Ok(Json(state.service.reports(me!(user)).await?))
}

async fn search<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<SearchResults>, QuipsError> {
    Ok(Json(
        state
            .service
            .search(me!(user), &query.q, query.before)
            .await?,
    ))
}

async fn tag<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(tag): Path<String>,
    Query(query): Query<PageQuery>,
) -> Result<Json<QuipPage>, QuipsError> {
    Ok(Json(
        state.service.tag(me!(user), &tag, query.before).await?,
    ))
}

async fn discover<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
) -> Result<Json<Discover>, QuipsError> {
    Ok(Json(state.service.discover(me!(user)).await?))
}

async fn notifications<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Query(query): Query<PageQuery>,
) -> Result<Json<NotificationPage>, QuipsError> {
    Ok(Json(
        state.service.notifications(me!(user), query.before).await?,
    ))
}

async fn unread<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
) -> Result<Json<serde_json::Value>, QuipsError> {
    let unread = state.service.unread(me!(user)).await?;
    Ok(Json(serde_json::json!({ "unread": unread })))
}

async fn mark_read<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
) -> Result<StatusCode, QuipsError> {
    state.service.mark_read(me!(user)).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn mute<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.mute(me!(user), &who, true).await?))
}

async fn unmute<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.mute(me!(user), &who, false).await?))
}

async fn block<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.block(me!(user), &who, true).await?))
}

async fn unblock<R: QuipsRepo, Auth: QuewdAuthorizationService, D: DirectMessages>(
    State(state): Ctx<R, Auth, D>,
    user: User<Auth>,
    Path(who): Path<String>,
) -> Result<Json<Profile>, QuipsError> {
    Ok(Json(state.service.block(me!(user), &who, false).await?))
}
