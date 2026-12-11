#![deny(missing_docs)]
//! Axum middleware for extracting client IP from requests.
//!
//! Requests reach services through our own proxies (edge, then the stack
//! proxy), each on a private address. The client is found like this:
//! 1. A direct peer that is not one of our proxies (a public address) is the
//!    client; any `X-Forwarded-For` it sent is ignored.
//! 2. Otherwise `X-Forwarded-For` is read right to left, skipping our proxies
//!    (private and loopback addresses, Caddy's `private_ranges`); the first
//!    other address is the client. If every hop is a proxy (local
//!    development), the first hop is used.
//! 3. With no header, the direct peer.

#[cfg(test)]
mod test;

use axum::{
    RequestPartsExt,
    extract::{ConnectInfo, FromRequestParts, rejection::ExtensionRejection},
    http::{HeaderName, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use std::{
    net::{AddrParseError, IpAddr, SocketAddr},
    str::{FromStr, Utf8Error},
};
use thiserror::Error;

/// The best guess at what the originating IP of a client request is.
///
/// Uses the last IP from the `X-Forwarded-For` header when present.
/// Falls back to the direct connection IP for environments without
/// a reverse proxy (e.g. local development).
#[derive(Debug)]
pub enum ClientIp {
    /// IP from the X-Forwarded-For header
    ForwardedFor(IpAddr),
    /// the direct ip of the client
    DirectIp(ConnectInfo<SocketAddr>),
}

impl std::fmt::Display for ClientIp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ClientIp::ForwardedFor(ip_addr) => write!(f, "{ip_addr}"),
            ClientIp::DirectIp(connect_info) => {
                write!(f, "{}:{}", connect_info.ip(), connect_info.port())
            }
        }
    }
}

impl ClientIp {
    /// get the [IpAddr] of the client
    pub fn origin_ip(&self) -> IpAddr {
        match self {
            ClientIp::ForwardedFor(ip) => *ip,
            ClientIp::DirectIp(connect_info) => connect_info.ip(),
        }
    }
}

/// The errors that can occur while extracting a [ClientIp]
#[derive(Debug, Error)]
pub enum ClientIpError {
    /// the header contained an invalid ip address (v4/v6) value
    #[error("invalid ip address {0:?}")]
    ParseErr(#[from] AddrParseError),
    /// the header contained non-ascii chars
    #[error("invalid ascii {0:?}")]
    InvalidAscii(#[from] Utf8Error),
    /// the axum server did not call into_make_service_with_conn_info
    #[error("Internal server err")]
    ExtensionErr(#[from] ExtensionRejection),
}

impl IntoResponse for ClientIpError {
    fn into_response(self) -> Response {
        let code = match &self {
            ClientIpError::ParseErr(_addr_parse_error) => StatusCode::BAD_REQUEST,
            ClientIpError::InvalidAscii(_utf8_error) => StatusCode::BAD_REQUEST,
            ClientIpError::ExtensionErr(_extension_rejection) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (code, self.to_string()).into_response()
    }
}

const X_FORWARDED_FOR_HEADER: HeaderName = HeaderName::from_static("x-forwarded-for");

impl<S> FromRequestParts<S> for ClientIp
where
    S: Send + Sync,
{
    type Rejection = ClientIpError;

    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        _state: &S,
    ) -> Result<Self, Self::Rejection> {
        let peer = parts.extensions.get::<ConnectInfo<SocketAddr>>().cloned();
        // Only our own proxy may tell us who the client is.
        if let Some(peer) = peer
            && !is_our_proxy(peer.ip())
        {
            return Ok(ClientIp::DirectIp(peer));
        }
        match parts.headers.get(X_FORWARDED_FOR_HEADER).map(parse_header) {
            Some(Ok(ip)) => Ok(ClientIp::ForwardedFor(ip)),
            Some(Err(e)) => Err(e),
            None => {
                let conn: ConnectInfo<SocketAddr> = parts.extract().await?;
                Ok(ClientIp::DirectIp(conn))
            }
        }
    }
}

/// Whether `ip` is one of our proxies: a private or loopback address, the
/// same set as Caddy's `trusted_proxies private_ranges`.
pub fn is_our_proxy(ip: IpAddr) -> bool {
    match ip.to_canonical() {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback(),
        IpAddr::V6(v6) => v6.is_loopback() || (v6.segments()[0] & 0xff00) == 0xfd00,
    }
}

/// The client in an `X-Forwarded-For` chain: the rightmost address that is
/// not one of our proxies, else the first hop.
fn parse_header(header: &HeaderValue) -> Result<IpAddr, ClientIpError> {
    let chain = str::from_utf8(header.as_bytes())?
        .split(',')
        .map(|hop| IpAddr::from_str(hop.trim()))
        .collect::<Result<Vec<_>, _>>()?;
    let client = chain
        .iter()
        .rev()
        .find(|ip| !is_our_proxy(**ip))
        .or_else(|| chain.first())
        .copied();
    // `split` always yields at least one hop, and an empty one fails to parse.
    Ok(client.expect("a parsed chain has a first hop"))
}
