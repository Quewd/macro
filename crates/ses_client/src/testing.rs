//! An in-process SMTP server for tests.

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;

/// Accepts mail from one sender and refuses every other, as the relays that
/// hold a verified sender do.
pub struct TestRelay {
    port: u16,
    accepted: mpsc::UnboundedReceiver<String>,
}

impl TestRelay {
    /// Starts a relay that accepts mail from `sender` only.
    pub async fn start(sender: &str) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("address").port();
        let (accept, accepted) = mpsc::unbounded_channel();
        let sender = format!("<{sender}>");
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                serve(stream, &sender, &accept).await;
            }
        });
        Self { port, accepted }
    }

    /// The client for this relay.
    pub fn client(&self) -> crate::SmtpRelay {
        crate::SmtpRelay::new("127.0.0.1".to_owned(), self.port)
    }

    /// The next message the relay accepted, as it was sent.
    pub fn accepted(&mut self) -> Option<String> {
        self.accepted.try_recv().ok()
    }
}

async fn serve(stream: TcpStream, sender: &str, accept: &mpsc::UnboundedSender<String>) {
    let (read, mut write) = stream.into_split();
    let mut lines = BufReader::new(read).lines();
    let _ = write.write_all(b"220 test\r\n").await;
    while let Ok(Some(line)) = lines.next_line().await {
        let reply: &[u8] = if line.starts_with("MAIL FROM:") && !line.contains(sender) {
            b"550 sender not allowed\r\n"
        } else if line == "DATA" {
            let _ = write.write_all(b"354 go\r\n").await;
            let mut message = String::new();
            while let Ok(Some(line)) = lines.next_line().await {
                if line == "." {
                    break;
                }
                message.push_str(&line);
                message.push('\n');
            }
            let _ = accept.send(message);
            b"250 OK\r\n"
        } else {
            b"250 OK\r\n"
        };
        if write.write_all(reply).await.is_err() {
            return;
        }
    }
}
