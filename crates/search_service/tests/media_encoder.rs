use search_service::{media_search::*, media_search_adapters::HttpQueryEncoder};

/// Serves one canned HTTP answer and returns the base url and the request seen.
fn serve_once(
    status: &'static str,
    body: &'static str,
) -> (String, std::thread::JoinHandle<String>) {
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let handle = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buf = vec![0u8; 8192];
        let n = stream.read(&mut buf).unwrap();
        let request = String::from_utf8_lossy(&buf[..n]).to_string();
        write!(
            stream,
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        request
    });
    (url, handle)
}

#[tokio::test]
async fn encodes_through_the_service() {
    let (url, server) = serve_once(
        "200 OK",
        r#"{"model_id":"m","dim":2,"embeddings":[[0.6,0.8]]}"#,
    );
    let encoder = HttpQueryEncoder::new(&url, "m", Some("t0k".into())).unwrap();
    let got = encoder.encode("red car").await.unwrap();
    assert_eq!(got.model_id, "m");
    assert_eq!(got.vector, vec![0.6, 0.8]);
    let request = server.join().unwrap();
    assert!(request.starts_with("POST /encode"));
    assert!(
        request
            .to_ascii_lowercase()
            .contains("authorization: bearer t0k")
    );
    assert!(request.contains(r#""texts":["red car"]"#));
}

#[tokio::test]
async fn a_failing_or_empty_encoder_is_an_error_not_a_vector() {
    let (url, _s) = serve_once("503 Service Unavailable", "{}");
    let encoder = HttpQueryEncoder::new(&url, "m", None).unwrap();
    assert!(matches!(
        encoder.encode("red car").await,
        Err(MediaSearchError::Encoder(_))
    ));
    let (url, _s) = serve_once("200 OK", r#"{"model_id":"m","embeddings":[]}"#);
    let encoder = HttpQueryEncoder::new(&url, "m", None).unwrap();
    assert!(matches!(
        encoder.encode("red car").await,
        Err(MediaSearchError::Encoder(_))
    ));
}
