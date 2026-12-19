//! Runs the real model on a spoken sentence. The model is 135 MB, so the test is
//! `#[ignore]`d and run on purpose, with a directory that holds (or may
//! receive) it:
//! `LOCAL_DICTATION_MODELS=/tmp/models cargo test -p local_dictation -- --ignored --nocapture`
//! The last real run is saved in 08_DOCS/proof/voice-yap/local-dictation-test.txt.

use local_dictation::{DEFAULT_MODEL, Transcriber, ensure_model};

#[tokio::test]
#[ignore = "downloads a 135 MB model; run with --ignored"]
async fn transcribes_a_spoken_sentence_with_every_fact() {
    let dir = std::env::var("LOCAL_DICTATION_MODELS")
        .expect("set LOCAL_DICTATION_MODELS to a directory for the model");
    let path = ensure_model(std::path::Path::new(&dir), &DEFAULT_MODEL, |_, _| {})
        .await
        .expect("model");
    let transcriber = Transcriber::load(&path).expect("load");
    let mut wav = hound::WavReader::open("tests/fixtures/send-todd-clips.wav").unwrap();
    let pcm: Vec<f32> = wav
        .samples::<i16>()
        .map(|s| s.unwrap() as f32 / 32768.0)
        .collect();
    let text = transcriber
        .transcribe(&pcm)
        .expect("transcribe")
        .to_lowercase();
    println!("transcript: {text}");
    for fact in [
        "todd anderson",
        "three clips",
        "friday",
        "three pm",
        "not add music",
    ] {
        assert!(text.contains(fact), "missing {fact:?} in {text:?}");
    }
}
