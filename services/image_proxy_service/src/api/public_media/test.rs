use super::*;

#[test]
fn expiry_is_a_30_day_boundary_30_to_60_days_ahead() {
    for now in [1_765_400_000, 1_799_000_000, 1_801_440_000] {
        let exp = bucket_expiry(now);
        assert_eq!(exp % BUCKET_SECONDS, 0);
        assert!(exp - now >= BUCKET_SECONDS && exp - now <= 2 * BUCKET_SECONDS);
    }
}

// The signature Node's createHmac gives for the same inputs (the old app's
// signer, packages/storage/cdn.ts): both sides must agree byte for byte.
#[test]
fn token_matches_the_media_cdn_signer() {
    let signer = ExploreMediaSigner::with_subjects("test-signing-key", vec![]);
    assert_eq!(
        signer.token("cms/a/b.mp4", 1_801_440_000).unwrap(),
        "1801440000.guest.AirjJglITE2JrJA2yf_ycptpkPOngr9T4deEEgNU3qs"
    );
}

#[test]
fn signs_only_the_bundled_subjects() {
    let signer = ExploreMediaSigner::new("k").expect("bundled subjects parse");
    let all = signer.sign_all(1_799_000_000).unwrap();
    assert!(all.tokens.len() > 100);
    assert!(all.tokens.keys().all(|subject| subject.starts_with("cms/")));
}
