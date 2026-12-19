use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// A server that answers every request on a connection with `ok` and keeps the
/// connection open, counting the connections it is given.
async fn keep_alive_server() -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let address = listener.local_addr().expect("address");
    let connections = Arc::new(AtomicUsize::new(0));
    let counted = connections.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                return;
            };
            counted.fetch_add(1, Ordering::SeqCst);
            tokio::spawn(async move {
                let mut buffer = [0u8; 4096];
                while let Ok(read) = socket.read(&mut buffer).await {
                    if read == 0 {
                        return;
                    }
                    let reply = "HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: keep-alive\r\n\r\nok";
                    if socket.write_all(reply.as_bytes()).await.is_err() {
                        return;
                    }
                }
            });
        }
    });
    (format!("http://{address}/"), connections)
}

/// After a Wi-Fi or VPN change a pooled connection can be dead without either
/// side being told: the next call waits on it until it times out. The daemon's
/// client therefore never reuses a connection, so every call below is on a
/// fresh one and the daemon recovers on the next refresh (~10 s), not after
/// a timeout.
#[tokio::test]
async fn the_daemon_client_never_reuses_a_connection() {
    let (url, connections) = keep_alive_server().await;
    let client = super::client();
    for _ in 0..3 {
        let body = client
            .get(&url)
            .timeout(Duration::from_secs(5))
            .send()
            .await
            .expect("send")
            .text()
            .await
            .expect("body");
        assert_eq!(body, "ok");
    }
    assert_eq!(connections.load(Ordering::SeqCst), 3);
}
