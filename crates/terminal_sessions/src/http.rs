//! The HTTP face of the session reader, for Quewd.
//!
//! Only Quewd gets in: every request needs a Quewd bearer token that Quewd's
//! own authentication service vouches for (a person, or an agent or bot
//! acting for them; see [`crate::auth`]), a loopback Host (so a rebound DNS
//! name cannot reach it), and an exact Quewd app origin (agents send the
//! app's origin too; a request without one is refused). Past the gate, Quewd
//! reaches everything: every session, every Hermes conversation and tool,
//! and replies. Replies are rate-limited and every one is written to an
//! audit log Eric can read (`GET /hermes/sends`).

use std::path::PathBuf;
use std::sync::Arc;
use std::time::SystemTime;

use axum::Router;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::auth::{Access, Caller};
use crate::hermes::{Hermes, HermesConversation, HermesError, HermesMessage};
use crate::sends::{Audit, SendRecord};
use crate::{Item, Page, SessionSummary, Source, discover, files_touched, find, read_page};

/// The port the bridge listens on, on 127.0.0.1.
pub const DEFAULT_PORT: u16 = 47616;

#[derive(Clone)]
struct Home(Arc<PathBuf>);

#[derive(Clone)]
struct Bridge {
    home: Home,
    hermes: Arc<Hermes>,
    audit: Arc<Audit>,
}

impl axum::extract::FromRef<Bridge> for Home {
    fn from_ref(bridge: &Bridge) -> Self {
        bridge.home.clone()
    }
}

/// The bridge's routes: sessions under `home`, Hermes through `hermes`, all
/// behind `access`.
pub fn router(home: PathBuf, hermes: Arc<Hermes>, access: Arc<Access>) -> Router {
    Router::new()
        .route("/sessions", get(list))
        .route("/sessions/{source}/{id}", get(read))
        .route("/computer", get(computer))
        .route("/hermes/conversations", get(hermes_conversations))
        .route("/hermes/messages", get(hermes_messages))
        .route("/hermes/send", post(hermes_send))
        .route("/hermes/sends", get(hermes_sends))
        .route("/hermes/tools/{name}", post(hermes_tool))
        .layer(middleware::from_fn_with_state(access, guard))
        .with_state(Bridge {
            audit: Arc::new(Audit::new(home.join(crate::sends::AUDIT_FILE))),
            home: Home(Arc::new(home)),
            hermes,
        })
}

fn loopback_host(headers: &HeaderMap) -> bool {
    let Some(host) = headers.get(header::HOST).and_then(|h| h.to_str().ok()) else {
        return false;
    };
    let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
    matches!(name, "127.0.0.1" | "localhost" | "[::1]")
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
}

async fn guard(State(access): State<Arc<Access>>, mut request: Request, next: Next) -> Response {
    let headers = request.headers();
    if !loopback_host(headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|o| o.to_str().ok())
        .map(str::to_owned);
    if !origin.as_deref().is_some_and(|o| access.origin_allowed(o)) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if request.method() == Method::OPTIONS {
        return with_cors(StatusCode::NO_CONTENT.into_response(), origin.as_deref());
    }
    if request.method() != Method::GET && request.method() != Method::POST {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let caller = match bearer(headers) {
        Some(token) => access.caller(token).await,
        None => None,
    };
    let Some(caller) = caller else {
        return with_cors(StatusCode::UNAUTHORIZED.into_response(), origin.as_deref());
    };
    request.extensions_mut().insert(caller);
    with_cors(next.run(request).await, origin.as_deref())
}

fn with_cors(mut response: Response, origin: Option<&str>) -> Response {
    if let Some(value) = origin.and_then(|o| HeaderValue::from_str(o).ok()) {
        let headers = response.headers_mut();
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
        headers.insert(header::VARY, HeaderValue::from_static("origin"));
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("authorization, content-type, x-quewd-agent"),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST"),
        );
        // Lets an https app page reach this http loopback server.
        headers.insert(
            "access-control-allow-private-network",
            HeaderValue::from_static("true"),
        );
    }
    response
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ListResponse {
    sessions: Vec<SessionSummary>,
}

async fn list(State(home): State<Home>) -> Response {
    let home = home.0.clone();
    match tokio::task::spawn_blocking(move || discover(&home, SystemTime::now())).await {
        Ok(sessions) => axum::Json(ListResponse { sessions }).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[derive(Deserialize)]
struct ReadQuery {
    after: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadResponse {
    session: SessionSummary,
    items: Vec<Item>,
    files: Vec<String>,
    next_offset: u64,
    reset: bool,
}

async fn read(
    State(home): State<Home>,
    Path((source, id)): Path<(String, String)>,
    Query(query): Query<ReadQuery>,
) -> Response {
    let Some(source) = Source::parse(&source) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let home = home.0.clone();
    let result = tokio::task::spawn_blocking(move || {
        let session = find(&home, source, &id, SystemTime::now())?;
        let page: Page = read_page(&session, query.after.unwrap_or(0)).ok()?;
        Some(ReadResponse {
            files: files_touched(&page.items),
            next_offset: page.next_offset,
            reset: page.reset,
            items: page.items,
            session,
        })
    })
    .await;
    match result {
        Ok(Some(body)) => axum::Json(body).into_response(),
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[derive(Serialize)]
struct ConversationsResponse {
    conversations: Vec<HermesConversation>,
}

async fn hermes_conversations(State(bridge): State<Bridge>) -> Response {
    match bridge.hermes.conversations().await {
        Ok(conversations) => axum::Json(ConversationsResponse { conversations }).into_response(),
        Err(error) => hermes_error(error),
    }
}

#[derive(Deserialize)]
struct MessagesQuery {
    key: String,
}

#[derive(Serialize)]
struct MessagesResponse {
    messages: Vec<HermesMessage>,
}

async fn hermes_messages(
    State(bridge): State<Bridge>,
    Query(query): Query<MessagesQuery>,
) -> Response {
    match bridge.hermes.messages(&query.key).await {
        Ok(messages) => axum::Json(MessagesResponse { messages }).into_response(),
        Err(error) => hermes_error(error),
    }
}

#[derive(Serialize)]
struct ComputerResponse {
    helpers: Vec<crate::computer::Helper>,
}

async fn computer(State(home): State<Home>) -> Response {
    let home = home.0.clone();
    match tokio::task::spawn_blocking(move || crate::computer::helpers(&home)).await {
        Ok(helpers) => axum::Json(ComputerResponse { helpers }).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

#[derive(Deserialize)]
struct SendRequest {
    key: String,
    text: String,
}

/// The agent a caller says it is (`x-quewd-agent`), for the audit log only.
const AGENT_HEADER: &str = "x-quewd-agent";

async fn hermes_send(
    State(bridge): State<Bridge>,
    axum::Extension(caller): axum::Extension<Caller>,
    headers: HeaderMap,
    axum::Json(request): axum::Json<SendRequest>,
) -> Response {
    let agent = headers
        .get(AGENT_HEADER)
        .and_then(|h| h.to_str().ok())
        .map(|a| a.chars().take(128).collect::<String>());
    if !bridge.audit.take_turn().await {
        bridge
            .audit
            .write(SendRecord::new(
                &caller,
                agent,
                &request.key,
                None,
                &request.text,
                "rate-limited",
            ))
            .await;
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    }
    let result = bridge.hermes.send(&request.key, &request.text).await;
    let (target, outcome) = match &result {
        Ok(sent) => (Some(sent.target.clone()), "sent"),
        Err(HermesError::Unknown) => (None, "unknown"),
        Err(_) => (None, "refused"),
    };
    bridge
        .audit
        .write(SendRecord::new(
            &caller,
            agent,
            &request.key,
            target,
            &request.text,
            outcome,
        ))
        .await;
    match result {
        Ok(sent) => axum::Json(sent).into_response(),
        Err(error) => hermes_error(error),
    }
}

async fn hermes_sends(State(bridge): State<Bridge>) -> Response {
    axum::Json(bridge.audit.recent().await).into_response()
}

async fn hermes_tool(
    State(bridge): State<Bridge>,
    Path(name): Path<String>,
    axum::Json(arguments): axum::Json<Value>,
) -> Response {
    match bridge.hermes.tool(&name, arguments).await {
        Ok(answer) => axum::Json(answer).into_response(),
        Err(error) => hermes_error(error),
    }
}

fn hermes_error(error: HermesError) -> Response {
    match error {
        HermesError::NotFound => StatusCode::NOT_FOUND,
        HermesError::NotAllowed(_) => StatusCode::FORBIDDEN,
        HermesError::BadText => StatusCode::UNPROCESSABLE_ENTITY,
        HermesError::NoChannel => StatusCode::CONFLICT,
        HermesError::BadTool => StatusCode::NOT_FOUND,
        HermesError::Ambiguous => StatusCode::CONFLICT,
        // It may have gone out: say so, never "failed".
        HermesError::Unknown => StatusCode::GATEWAY_TIMEOUT,
        HermesError::Unavailable(_) | HermesError::Protocol => StatusCode::SERVICE_UNAVAILABLE,
    }
    .into_response()
}

#[cfg(test)]
mod test;
