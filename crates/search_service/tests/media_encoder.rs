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

mod text_search_is_not_held_up {
    use std::time::{Duration, Instant};

    use search_service::media_search::guard::InSearchGuard;
    use search_service::media_search::{MediaSearchError, QueryEncoder};
    use search_service::media_search_adapters::HttpQueryEncoder;

    /// What a unified search does with media: media beside the text search,
    /// the text search never waiting on it beyond the guard's limit.
    async fn search_with_media(
        guard: &InSearchGuard,
        encoder: &HttpQueryEncoder,
    ) -> (Duration, bool) {
        let started = Instant::now();
        let media = guard.run(async {
            encoder
                .encode("red car")
                .await
                .map_err(|e: MediaSearchError| e)
        });
        let text = async {
            tokio::time::sleep(Duration::from_millis(50)).await; // the text search
            "text results"
        };
        let (media, text) = tokio::join!(media, text);
        assert_eq!(text, "text results");
        (started.elapsed(), media.is_some())
    }

    #[tokio::test]
    async fn encoder_stopped_costs_one_search_almost_nothing_then_nothing() {
        // Nothing listens on this port.
        let encoder = HttpQueryEncoder::new("http://127.0.0.1:9", "m", None).unwrap();
        let guard = InSearchGuard::new(Duration::from_secs(2), Duration::from_secs(30));
        let (first, got) = search_with_media(&guard, &encoder).await;
        println!("encoder stopped: first search {first:?}, media {got}");
        assert!(!got && first < Duration::from_millis(500));
        assert!(guard.cooling_down());
        let (second, _) = search_with_media(&guard, &encoder).await;
        println!("encoder stopped: second search {second:?} (cooldown)");
        assert!(second < Duration::from_millis(200));
    }

    #[tokio::test]
    async fn encoder_hanging_costs_one_search_the_time_limit_then_nothing() {
        // Accepts the connection and never answers.
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let hold = tokio::spawn(async move {
            let mut held = vec![];
            while let Ok((socket, _)) = listener.accept().await {
                held.push(socket);
            }
        });
        let encoder =
            HttpQueryEncoder::new(&format!("http://127.0.0.1:{port}"), "m", None).unwrap();
        let guard = InSearchGuard::new(Duration::from_millis(600), Duration::from_secs(30));
        let (first, got) = search_with_media(&guard, &encoder).await;
        println!("encoder hanging: first search {first:?}, media {got}");
        assert!(!got);
        assert!(first >= Duration::from_millis(500) && first < Duration::from_millis(900));
        let (second, _) = search_with_media(&guard, &encoder).await;
        println!("encoder hanging: second search {second:?} (cooldown)");
        assert!(second < Duration::from_millis(200));
        hold.abort();
    }
}

#[tokio::test]
async fn text_results_wait_at_most_the_grace_for_media() {
    use search_service::media_search::guard::ready_within;
    use std::time::{Duration, Instant};
    let slow = tokio::spawn(async {
        tokio::time::sleep(Duration::from_secs(2)).await;
        vec![1]
    });
    let started = Instant::now();
    let got: Vec<i32> = ready_within(slow, Duration::from_millis(150)).await;
    println!("slow media: text waited {:?}", started.elapsed());
    assert!(got.is_empty() && started.elapsed() < Duration::from_millis(400));
    let quick = tokio::spawn(async { vec![7] });
    let got: Vec<i32> = ready_within(quick, Duration::from_millis(150)).await;
    assert_eq!(got, vec![7]);
}
