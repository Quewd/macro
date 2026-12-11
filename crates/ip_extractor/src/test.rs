use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use axum::{
    extract::{ConnectInfo, FromRequestParts},
    http::{HeaderValue, Request, StatusCode},
    response::IntoResponse,
};

use super::*;

// -- parse_header tests --

#[test]
fn parse_single_ipv4() {
    let header = HeaderValue::from_static("203.0.113.50");
    let ip = parse_header(&header).unwrap();
    assert_eq!(ip, IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50)));
}

#[test]
fn parse_single_ipv6() {
    let header = HeaderValue::from_static("2001:db8::1");
    let ip = parse_header(&header).unwrap();
    assert_eq!(
        ip,
        IpAddr::V6(Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1))
    );
}

#[test]
fn parse_skips_our_proxies_at_the_end_of_the_chain() {
    let header = HeaderValue::from_static("203.0.113.50, 10.0.0.1, 192.168.1.1");
    let ip = parse_header(&header).unwrap();
    assert_eq!(ip, IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50)));
}

#[test]
fn parse_takes_the_rightmost_outside_address() {
    // A client can prepend anything; the hop our proxy recorded wins.
    let header = HeaderValue::from_static("198.51.100.9, 203.0.113.50, 10.0.0.1");
    let ip = parse_header(&header).unwrap();
    assert_eq!(ip, IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50)));
}

#[test]
fn parse_with_whitespace() {
    let header = HeaderValue::from_static("  203.0.113.50  ");
    let ip = parse_header(&header).unwrap();
    assert_eq!(ip, IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50)));
}

#[test]
fn parse_invalid_returns_error() {
    let header = HeaderValue::from_static("not-an-ip");
    let err = parse_header(&header).unwrap_err();
    assert!(matches!(err, ClientIpError::ParseErr(_)));
}

#[test]
fn parse_loopback() {
    let header = HeaderValue::from_static("127.0.0.1");
    let ip = parse_header(&header).unwrap();
    assert_eq!(ip, IpAddr::V4(Ipv4Addr::LOCALHOST));
}

// -- ClientIp::origin_ip tests --

#[test]
fn origin_ip_forwarded_for() {
    let ip = IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50));
    let client_ip = ClientIp::ForwardedFor(ip);
    assert_eq!(client_ip.origin_ip(), ip);
}

#[test]
fn origin_ip_direct_ip() {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 1)), 12345);
    let client_ip = ClientIp::DirectIp(ConnectInfo(addr));
    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V4(Ipv4Addr::new(192, 168, 1, 1))
    );
}

#[test]
fn origin_ip_direct_ip_v6() {
    let addr = SocketAddr::new(IpAddr::V6(Ipv6Addr::LOCALHOST), 443);
    let client_ip = ClientIp::DirectIp(ConnectInfo(addr));
    assert_eq!(client_ip.origin_ip(), IpAddr::V6(Ipv6Addr::LOCALHOST));
}

// -- Display tests --

#[test]
fn display_forwarded_for() {
    let ip = IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50));
    let client_ip = ClientIp::ForwardedFor(ip);
    assert_eq!(client_ip.to_string(), "203.0.113.50");
}

#[test]
fn display_direct_ip() {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 1)), 8080);
    let client_ip = ClientIp::DirectIp(ConnectInfo(addr));
    assert_eq!(client_ip.to_string(), "192.168.1.1:8080");
}

// -- FromRequestParts tests --

#[tokio::test]
async fn prefers_x_forwarded_for() {
    let (mut parts, _body) = Request::builder()
        .header("x-forwarded-for", "203.0.113.50")
        .body(())
        .unwrap()
        .into_parts();

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert!(matches!(client_ip, ClientIp::ForwardedFor(_)));
    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50))
    );
}

#[tokio::test]
async fn x_forwarded_for_ipv6() {
    let (mut parts, _body) = Request::builder()
        .header("x-forwarded-for", "2001:db8::1")
        .body(())
        .unwrap()
        .into_parts();

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V6(Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1))
    );
}

#[tokio::test]
async fn x_forwarded_for_skips_our_proxies() {
    let (mut parts, _body) = Request::builder()
        .header("x-forwarded-for", "203.0.113.50, 10.0.0.1, 192.168.1.1")
        .body(())
        .unwrap()
        .into_parts();

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50))
    );
}

#[tokio::test]
async fn falls_back_to_connect_info_when_no_forwarded_header() {
    let (mut parts, _body) = Request::builder().body(()).unwrap().into_parts();
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 100)), 9000);
    parts.extensions.insert(ConnectInfo(addr));

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert!(matches!(client_ip, ClientIp::DirectIp(_)));
    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V4(Ipv4Addr::new(192, 168, 1, 100))
    );
}

#[tokio::test]
async fn forwarded_header_preferred_over_connect_info() {
    let (mut parts, _body) = Request::builder()
        .header("x-forwarded-for", "203.0.113.50")
        .body(())
        .unwrap()
        .into_parts();
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 100)), 9000);
    parts.extensions.insert(ConnectInfo(addr));

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert!(matches!(client_ip, ClientIp::ForwardedFor(_)));
    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50))
    );
}

#[tokio::test]
async fn no_header_no_connect_info_returns_error() {
    let (mut parts, _body) = Request::builder().body(()).unwrap().into_parts();

    let err = ClientIp::from_request_parts(&mut parts, &())
        .await
        .unwrap_err();
    assert!(matches!(err, ClientIpError::ExtensionErr(_)));
}

#[tokio::test]
async fn invalid_forwarded_address_returns_error() {
    let (mut parts, _body) = Request::builder()
        .header("x-forwarded-for", "not-an-ip")
        .body(())
        .unwrap()
        .into_parts();

    let err = ClientIp::from_request_parts(&mut parts, &())
        .await
        .unwrap_err();
    assert!(matches!(err, ClientIpError::ParseErr(_)));
}

// -- ClientIpError::into_response tests --

#[test]
fn error_response_parse_err_is_400() {
    let err: ClientIpError = "not-an-ip".parse::<IpAddr>().unwrap_err().into();
    let response = err.into_response();
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[test]
fn error_response_invalid_ascii_is_400() {
    #[expect(invalid_from_utf8)]
    let err = ClientIpError::InvalidAscii(std::str::from_utf8(b"\xff").unwrap_err());
    let response = err.into_response();
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

// -- Behind our proxies (edge -> stack proxy -> service) --

fn behind(peer: [u8; 4], forwarded: &'static str) -> axum::http::request::Parts {
    let (mut parts, _body) = Request::builder()
        .header("x-forwarded-for", forwarded)
        .body(())
        .unwrap()
        .into_parts();
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::from(peer)), 9000);
    parts.extensions.insert(ConnectInfo(addr));
    parts
}

/// The edge records the client, the stack proxy appends the edge: the client
/// is the nearest address that is not one of our proxies.
#[tokio::test]
async fn a_proxy_chain_resolves_to_the_client_not_the_proxy() {
    let mut parts = behind([172, 18, 0, 7], "203.0.113.50, 172.18.0.5");

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50))
    );
}

/// Two sign-ups from different people behind the same proxies land in
/// different buckets.
#[tokio::test]
async fn different_clients_behind_the_same_proxy_stay_apart() {
    let mut first = behind([172, 18, 0, 7], "203.0.113.50, 172.18.0.5");
    let mut second = behind([172, 18, 0, 7], "198.51.100.23, 172.18.0.5");

    let first = ClientIp::from_request_parts(&mut first, &()).await.unwrap();
    let second = ClientIp::from_request_parts(&mut second, &()).await.unwrap();

    assert_ne!(first.origin_ip(), second.origin_ip());
}

/// A forwarded header only counts when our own proxy (a private address)
/// sent the request; from anyone else it is ignored.
#[tokio::test]
async fn a_forwarded_header_from_an_outside_peer_is_ignored() {
    let mut parts = behind([203, 0, 113, 50], "198.51.100.9");

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert_eq!(
        client_ip.origin_ip(),
        IpAddr::V4(Ipv4Addr::new(203, 0, 113, 50))
    );
}

/// Only proxies in the chain (local development): fall back to the address
/// furthest from us, the closest thing to the client there is.
#[tokio::test]
async fn an_all_proxy_chain_falls_back_to_the_first_hop() {
    let mut parts = behind([172, 18, 0, 7], "10.0.0.1, 172.18.0.5");

    let client_ip = ClientIp::from_request_parts(&mut parts, &()).await.unwrap();

    assert_eq!(client_ip.origin_ip(), IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1)));
}

#[test]
fn our_proxies_are_private_and_loopback_addresses() {
    for ip in ["10.1.2.3", "172.18.0.5", "192.168.1.1", "127.0.0.1", "::1", "fd00::1", "::ffff:172.18.0.5"] {
        assert!(is_our_proxy(ip.parse().unwrap()), "{ip}");
    }
    for ip in ["203.0.113.50", "8.8.8.8", "2001:db8::1", "100.64.0.1"] {
        assert!(!is_our_proxy(ip.parse().unwrap()), "{ip}");
    }
}
