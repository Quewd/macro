//! The read-only HTTP face of the session reader, for the app.
//!
//! Only GETs exist. Every request must carry [`BRIDGE_HEADER`] (so a browser
//! sends a preflight first) and, from a browser, an app origin; the Host must
//! be loopback, so a rebound DNS name cannot reach it either.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::SystemTime;

use axum::Router;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use serde::{Deserialize, Serialize};

use crate::{Item, Page, SessionSummary, Source, discover, files_touched, find, read_page};

/// The header every request must send.
pub const BRIDGE_HEADER: &str = "x-quewd-session-bridge";
/// The port the bridge listens on, on 127.0.0.1.
pub const DEFAULT_PORT: u16 = 47616;

#[derive(Clone)]
struct Home(Arc<PathBuf>);

/// The bridge's routes, reading sessions under `home`.
pub fn router(home: PathBuf) -> Router {
    Router::new()
        .route("/sessions", get(list))
        .route("/sessions/{source}/{id}", get(read))
        .layer(middleware::from_fn(guard))
        .with_state(Home(Arc::new(home)))
}

/// Origins the app runs at: its dev servers, and the desktop shell.
fn allowed_origin(origin: &str) -> bool {
    if origin == "tauri://localhost" || origin == "https://tauri.localhost" {
        return true;
    }
    ["http://localhost:", "http://127.0.0.1:"]
        .iter()
        .any(|prefix| {
            origin
                .strip_prefix(prefix)
                .is_some_and(|port| !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()))
        })
}

fn loopback_host(headers: &HeaderMap) -> bool {
    let Some(host) = headers.get(header::HOST).and_then(|h| h.to_str().ok()) else {
        return false;
    };
    let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
    matches!(name, "127.0.0.1" | "localhost" | "[::1]")
}

async fn guard(request: Request, next: Next) -> Response {
    let headers = request.headers();
    if !loopback_host(headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|o| o.to_str().ok())
        .map(str::to_owned);
    if let Some(origin) = &origin {
        if !allowed_origin(origin) {
            return StatusCode::FORBIDDEN.into_response();
        }
    }
    if request.method() == Method::OPTIONS {
        return with_cors(StatusCode::NO_CONTENT.into_response(), origin.as_deref());
    }
    if request.method() != Method::GET {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    if headers.get(BRIDGE_HEADER).and_then(|h| h.to_str().ok()) != Some("1") {
        return StatusCode::FORBIDDEN.into_response();
    }
    with_cors(next.run(request).await, origin.as_deref())
}

fn with_cors(mut response: Response, origin: Option<&str>) -> Response {
    if let Some(value) = origin.and_then(|o| HeaderValue::from_str(o).ok()) {
        let headers = response.headers_mut();
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, value);
        headers.insert(header::VARY, HeaderValue::from_static("origin"));
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static(BRIDGE_HEADER),
        );
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET"),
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

#[cfg(test)]
mod test;
