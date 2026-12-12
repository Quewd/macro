use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
};

use super::*;

const ADDRESS: &str = "someone@example.com";
const RIGHT: &str = "abcd-efgh-ijkl-mnop";

/// A minimal IMAP server: greets, accepts LOGIN only for ADDRESS/RIGHT,
/// answers LOGOUT.
async fn fake_server() -> ImapEndpoint {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            tokio::spawn(async move {
                let (read, mut write) = socket.into_split();
                let mut lines = BufReader::new(read).lines();
                write.write_all(b"* OK fake ready\r\n").await.ok();
                while let Ok(Some(line)) = lines.next_line().await {
                    let mut parts = line.splitn(3, ' ');
                    let tag = parts.next().unwrap_or_default().to_owned();
                    let command = parts.next().unwrap_or_default().to_ascii_uppercase();
                    let rest = parts.next().unwrap_or_default();
                    let reply = match command.as_str() {
                        "LOGIN" if rest == format!("\"{ADDRESS}\" \"{RIGHT}\"") => {
                            format!("{tag} OK LOGIN completed\r\n")
                        }
                        "LOGIN" => format!("{tag} NO [AUTHENTICATIONFAILED] bad\r\n"),
                        "LOGOUT" => format!("* BYE\r\n{tag} OK LOGOUT completed\r\n"),
                        _ => format!("{tag} BAD unknown\r\n"),
                    };
                    write.write_all(reply.as_bytes()).await.ok();
                }
            });
        }
    });
    ImapEndpoint::plain("127.0.0.1", port)
}

#[tokio::test]
async fn the_right_app_password_logs_in() {
    let endpoint = fake_server().await;
    let login = IcloudLogin::new(" SomeOne@Example.com ", RIGHT).expect("valid login");
    verify(&endpoint, &login).await.expect("accepted");
}

#[tokio::test]
async fn a_wrong_app_password_is_rejected_not_unavailable() {
    let endpoint = fake_server().await;
    let login = IcloudLogin::new(ADDRESS, "wxyz-wxyz-wxyz-wxyz").expect("valid shape");
    assert!(matches!(
        verify(&endpoint, &login).await,
        Err(ImapError::Rejected)
    ));
}

#[tokio::test]
async fn an_unreachable_server_is_unavailable_not_rejected() {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);
    let login = IcloudLogin::new(ADDRESS, RIGHT).expect("valid login");
    assert!(matches!(
        verify(&ImapEndpoint::plain("127.0.0.1", port), &login).await,
        Err(ImapError::Unavailable(_))
    ));
}

#[test]
fn the_password_never_prints() {
    let login = IcloudLogin::new(ADDRESS, RIGHT).expect("valid login");
    let printed = format!("{login:?}");
    assert!(!printed.contains(RIGHT), "{printed}");
    assert!(printed.contains("REDACTED"));
}

#[test]
fn a_login_round_trips_through_its_secret() {
    let login = IcloudLogin::new(ADDRESS, RIGHT).expect("valid login");
    let back = IcloudLogin::from_secret(&login.to_secret()).expect("reads back");
    assert_eq!(back.address, ADDRESS);
    assert_eq!(back.password.expose(), RIGHT);
}

#[test]
fn malformed_logins_are_refused() {
    assert_eq!(
        IcloudLogin::new("no-at-sign", RIGHT).err(),
        Some(InvalidLogin)
    );
    assert_eq!(IcloudLogin::new(ADDRESS, "  ").err(), Some(InvalidLogin));
    assert_eq!(
        IcloudLogin::new("a b@example.com", RIGHT).err(),
        Some(InvalidLogin)
    );
    assert_eq!(
        IcloudLogin::new(ADDRESS, "abc\ndef").err(),
        Some(InvalidLogin)
    );
}

#[test]
fn only_a_refused_credential_asks_to_reconnect() {
    assert!(matches!(
        login_refusal("[AUTHENTICATIONFAILED] Authentication failed."),
        ImapError::Rejected
    ));
    assert!(matches!(login_refusal("LOGIN failed"), ImapError::Rejected));
    for busy in [
        "[UNAVAILABLE] Try again later",
        "[LIMIT] Too many connections",
        "[inuse] mailbox in use",
        "[ALERT] Account temporarily locked, try later",
        "[THROTTLED] slow down",
        "[CONTACTADMIN]",
    ] {
        assert!(
            matches!(login_refusal(busy), ImapError::Unavailable(_)),
            "{busy}"
        );
    }
}

#[test]
fn a_moved_message_is_found_again_by_its_message_id() {
    use crate::mailbox::message_id_header;
    assert_eq!(
        message_id_header(b"Message-ID: <msg-0@example.com>\r\n\r\n").as_deref(),
        Some("msg-0@example.com")
    );
    assert_eq!(
        message_id_header(b"message-id:\r\n <folded@example.com>\r\n\r\n").as_deref(),
        Some("folded@example.com")
    );
    assert_eq!(message_id_header(b"\r\n"), None);
    assert_eq!(message_id_header(b"Message-ID: <a\"b@example.com>\r\n"), None);
}
