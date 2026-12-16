use super::*;

const PRIVATE_KEY: &str = include_str!(
    "../../../../../crates/call/src/outbound/s3_recording_storage/test_private_key.pem"
);

/// Files kept in LocalStack sit behind the same signature check as a CDN's.
#[test]
fn a_link_is_signed_when_files_live_in_local_storage() {
    // SAFETY: only ever set, to one value; no test in this crate needs it absent.
    unsafe { std::env::set_var("LOCAL_AWS_URL", "http://localstack:4566") };
    let options = get_cloudfront_signed_options("key-id", PRIVATE_KEY, 900).unwrap();

    let link = get_presigned_url("https://files.example.test/doc-storage", "o/d/1", &options)
        .expect("the link is signed");

    assert!(
        link.starts_with("https://files.example.test/doc-storage/o/d/1?"),
        "{link}"
    );
    for parameter in ["Expires=", "Signature=", "Key-Pair-Id=key-id"] {
        assert!(link.contains(parameter), "{parameter} missing from {link}");
    }
}

#[test]
fn an_unusable_key_hands_out_no_link() {
    let options = get_cloudfront_signed_options("key-id", "local", 900).unwrap();

    assert!(get_presigned_url("https://files.example.test", "o/d/1", &options).is_err());
}
