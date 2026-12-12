use super::*;

#[test]
fn window_starts_on_a_3_hour_boundary() {
    for now in [1_765_400_000, 1_799_000_000, 1_801_440_000] {
        let start = window_start(now);
        assert_eq!(start % WINDOW_SECONDS, 0);
        assert!(now - start < WINDOW_SECONDS);
    }
}

#[tokio::test]
async fn presigns_a_7_day_r2_get_for_each_bundled_file_key() {
    let signer = test_signer();
    let now = 1_799_000_000;
    let all = signer.sign_all(now).await.unwrap();
    assert!(all.urls.len() > 100);
    assert_eq!(all.expires, window_start(now) + 604_800);
    for (key, url) in &all.urls {
        assert!(key.starts_with("cms/") && presignable(key), "{key}");
        assert!(
            url.starts_with(&format!(
                "https://account.r2.cloudflarestorage.com/media/{key}?"
            )),
            "{url}"
        );
        assert!(url.contains("X-Amz-Algorithm=AWS4-HMAC-SHA256"), "{url}");
        assert!(url.contains("X-Amz-Expires=604800"), "{url}");
        assert!(url.contains("X-Amz-Signature="), "{url}");
        assert!(url.contains("%2Fauto%2Fs3%2Faws4_request"), "{url}");
    }
}

#[tokio::test]
async fn same_window_same_addresses() {
    let signer = test_signer();
    let a = signer.sign_all(1_799_000_000).await.unwrap();
    let b = signer.sign_all(1_799_000_000 + 60).await.unwrap();
    assert_eq!(a.urls, b.urls);
}

#[test]
fn hls_is_not_presigned() {
    let signer = ExploreMediaSigner::with_subjects(
        ExploreMediaStore {
            endpoint: "https://account.r2.cloudflarestorage.com",
            access_key_id: "k",
            secret_access_key: "s",
            bucket: DEFAULT_BUCKET,
        },
        vec![
            "cms/m4k-v1/a/".into(),
            "cms/m4k-v1/a/hls/index.m3u8".into(),
            "cms/m4k-v1/a/loop.mp4".into(),
        ],
    );
    assert_eq!(signer.keys.as_ref(), ["cms/m4k-v1/a/loop.mp4".to_owned()]);
}
