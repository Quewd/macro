use super::*;
use crate::domain::Recording;
use bytes::Bytes;
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn transcriber(server: &MockServer) -> GeminiTranscriber {
    let key = "test-google-key-0123456789";
    GeminiTranscriber::with_api_base(key, Some(&format!("{}/v1beta", server.uri()))).unwrap()
}

/// One second of 8 kHz mono 16-bit PCM silence as WAV.
fn wav() -> Bytes {
    let data = vec![0u8; 16_000];
    let mut out = Vec::new();
    out.extend(b"RIFF");
    out.extend((36 + data.len() as u32).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(8000u32.to_le_bytes());
    out.extend(16_000u32.to_le_bytes());
    out.extend(2u16.to_le_bytes());
    out.extend(16u16.to_le_bytes());
    out.extend(b"data");
    out.extend((data.len() as u32).to_le_bytes());
    out.extend(data);
    Bytes::from(out)
}

fn recording() -> Recording {
    Recording::new(wav(), Some("en".parse().unwrap())).unwrap()
}

#[tokio::test]
async fn posts_inline_audio_with_the_server_key_and_returns_the_text() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/v1beta/models/gemini-3.8-flash:generateContent"))
        .and(header("x-goog-api-key", "test-google-key-0123456789"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "candidates": [{"content": {"parts": [{"text": "Hello there."}]}}]
        })))
        .expect(1)
        .mount(&server)
        .await;

    let transcript = transcriber(&server).transcribe(recording()).await.unwrap();

    assert_eq!(transcript.text, "Hello there.");
    assert!((transcript.duration_seconds - 1.0).abs() < 0.05);
    let requests = server.received_requests().await.unwrap();
    let body: serde_json::Value = serde_json::from_slice(&requests[0].body).unwrap();
    let parts = &body["contents"][0]["parts"];
    assert!(parts[0]["text"].as_str().unwrap().contains("verbatim"));
    assert!(parts[0]["text"].as_str().unwrap().contains("\"en\""));
    assert_eq!(parts[1]["inline_data"]["mime_type"], "audio/wav");
    assert!(!parts[1]["inline_data"]["data"].as_str().unwrap().is_empty());
}

#[tokio::test]
async fn a_provider_rejection_is_a_plain_provider_error() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(403).set_body_string("secret detail"))
        .mount(&server)
        .await;
    let error = transcriber(&server)
        .transcribe(recording())
        .await
        .unwrap_err();
    assert_eq!(error, DictationError::Provider);
}

#[tokio::test]
async fn a_response_without_a_candidate_is_a_provider_error() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"candidates": []})))
        .mount(&server)
        .await;
    let error = transcriber(&server)
        .transcribe(recording())
        .await
        .unwrap_err();
    assert_eq!(error, DictationError::Provider);
}

#[tokio::test]
async fn silence_yields_empty_text() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "candidates": [{"content": {"parts": []}}]
        })))
        .mount(&server)
        .await;
    let transcript = transcriber(&server).transcribe(recording()).await.unwrap();
    assert_eq!(transcript.text, "");
}

#[test]
fn usage_is_metered_under_its_own_audio_priced_id() {
    let server_less = GeminiTranscriber::with_api_base("test-google-key-0123456789", None).unwrap();
    assert_eq!(server_less.model_id(), "gemini-3.8-flash-transcribe");
}
