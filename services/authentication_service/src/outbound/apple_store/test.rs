use base64::Engine;
use chrono::Duration;
use jsonwebtoken::{EncodingKey, Header};
use openssl::asn1::Asn1Time;
use openssl::bn::BigNum;
use openssl::ec::{EcGroup, EcKey};
use openssl::hash::MessageDigest;
use openssl::nid::Nid;
use openssl::pkey::{PKey, Private};
use openssl::x509::extension::BasicConstraints;
use openssl::x509::{X509Builder, X509Extension, X509NameBuilder};
use serde_json::json;

use super::*;

const BUNDLE: &str = "com.quewd.mobile";
const TOKEN: &str = "0193a3f0-0000-7000-8000-000000000001";

/// OpenSSL's OID table is process-wide: register each marker once.
fn marker_nid(oid: &str) -> Nid {
    static LEAF: std::sync::LazyLock<Nid> = std::sync::LazyLock::new(|| {
        Nid::create("1.2.840.113635.100.6.11.1", "appleLeaf", "appleLeaf").unwrap()
    });
    static MID: std::sync::LazyLock<Nid> = std::sync::LazyLock::new(|| {
        Nid::create("1.2.840.113635.100.6.2.1", "appleMid", "appleMid").unwrap()
    });
    if oid.ends_with("6.11.1") { *LEAF } else { *MID }
}

struct Chain {
    root: X509,
    leaf_key: PKey<Private>,
    x5c: Vec<String>,
}

fn key() -> PKey<Private> {
    let group = EcGroup::from_curve_name(Nid::X9_62_PRIME256V1).unwrap();
    PKey::from_ec_key(EcKey::generate(&group).unwrap()).unwrap()
}

fn cert(
    name: &str,
    key: &PKey<Private>,
    issuer: Option<(&X509, &PKey<Private>)>,
    marker: Option<&str>,
    serial: u32,
) -> X509 {
    let mut subject = X509NameBuilder::new().unwrap();
    subject.append_entry_by_text("CN", name).unwrap();
    let subject = subject.build();
    let mut builder = X509Builder::new().unwrap();
    builder.set_version(2).unwrap();
    builder
        .set_serial_number(&BigNum::from_u32(serial).unwrap().to_asn1_integer().unwrap())
        .unwrap();
    builder.set_subject_name(&subject).unwrap();
    builder
        .set_issuer_name(issuer.map_or(&subject, |(cert, _)| cert.subject_name()))
        .unwrap();
    builder.set_pubkey(key).unwrap();
    builder
        .set_not_before(&Asn1Time::days_from_now(0).unwrap())
        .unwrap();
    builder
        .set_not_after(&Asn1Time::days_from_now(30).unwrap())
        .unwrap();
    if issuer.is_none() || marker.is_some_and(|m| m.ends_with("6.2.1")) {
        builder
            .append_extension(BasicConstraints::new().ca().build().unwrap())
            .unwrap();
    }
    if let Some(oid) = marker {
        let nid = marker_nid(oid);
        #[expect(deprecated, reason = "a test-only marker extension by NID")]
        let extension = X509Extension::new_nid(None, None, nid, "ASN1:NULL").unwrap();
        builder.append_extension(extension).unwrap();
    }
    builder
        .sign(issuer.map_or(key, |(_, k)| k), MessageDigest::sha256())
        .unwrap();
    builder.build()
}

fn chain(leaf_marker: Option<&str>, intermediate_marker: Option<&str>) -> Chain {
    let (root_key, mid_key, leaf_key) = (key(), key(), key());
    let root = cert("Test Root", &root_key, None, None, 1);
    let mid = cert(
        "Test Intermediate",
        &mid_key,
        Some((&root, &root_key)),
        intermediate_marker,
        2,
    );
    let leaf = cert(
        "Test Leaf",
        &leaf_key,
        Some((&mid, &mid_key)),
        leaf_marker,
        3,
    );
    let std = base64::engine::general_purpose::STANDARD;
    Chain {
        x5c: [&leaf, &mid, &root]
            .iter()
            .map(|c| std.encode(c.to_der().unwrap()))
            .collect(),
        root,
        leaf_key,
    }
}

fn good_chain() -> Chain {
    chain(
        Some("1.2.840.113635.100.6.11.1"),
        Some("1.2.840.113635.100.6.2.1"),
    )
}

fn sign(chain: &Chain, payload: serde_json::Value) -> String {
    let mut header = Header::new(Algorithm::ES256);
    header.x5c = Some(chain.x5c.clone());
    let pem = chain.leaf_key.private_key_to_pem_pkcs8().unwrap();
    jsonwebtoken::encode(&header, &payload, &EncodingKey::from_ec_pem(&pem).unwrap()).unwrap()
}

fn verifier(chain: &Chain) -> AppleVerifier {
    AppleVerifier::with_roots(vec![chain.root.clone()], BUNDLE)
}

fn now() -> DateTime<Utc> {
    Utc::now()
}

fn tx(now: DateTime<Utc>) -> serde_json::Value {
    json!({
        "originalTransactionId": "1000", "transactionId": "1001",
        "productId": "p.premium", "bundleId": BUNDLE, "appAccountToken": TOKEN.to_uppercase(),
        "environment": "Sandbox", "type": "Auto-Renewable Subscription",
        "expiresDate": (now + Duration::days(30)).timestamp_millis(),
        "signedDate": now.timestamp_millis(),
    })
}

#[test]
fn a_transaction_signed_by_a_trusted_chain_becomes_facts() {
    let chain = good_chain();
    let now = now();
    let facts = verifier(&chain)
        .transaction(&sign(&chain, tx(now)), now)
        .unwrap();
    assert_eq!(facts.store_ref, "1000");
    assert_eq!(facts.product_id, "p.premium");
    assert_eq!(facts.account_token.as_deref(), Some(TOKEN));
    assert_eq!(facts.state, StoreState::Active);
    assert_eq!(facts.environment, Environment::Sandbox);
    assert!(!facts.trial);
}

#[test]
fn a_chain_to_another_root_is_not_trusted() {
    let attacker = good_chain();
    let ours = good_chain();
    let now = now();
    // Signed by the attacker's own, perfectly well-formed chain.
    let result = verifier(&ours).transaction(&sign(&attacker, tx(now)), now);
    assert!(matches!(result, Err(AppleError::UntrustedChain)));
}

#[test]
fn the_pinned_apple_root_rejects_a_test_chain() {
    let chain = good_chain();
    let now = now();
    let real = AppleVerifier::new(BUNDLE).unwrap();
    assert!(matches!(
        real.transaction(&sign(&chain, tx(now)), now),
        Err(AppleError::UntrustedChain)
    ));
}

#[test]
fn a_chain_without_apples_marker_extensions_is_not_trusted() {
    let now = now();
    for chain in [
        chain(None, Some("1.2.840.113635.100.6.2.1")),
        chain(Some("1.2.840.113635.100.6.11.1"), None),
    ] {
        assert!(matches!(
            verifier(&chain).transaction(&sign(&chain, tx(now)), now),
            Err(AppleError::UntrustedChain)
        ));
    }
}

#[test]
fn a_tampered_payload_fails_the_signature() {
    let chain = good_chain();
    let now = now();
    let jws = sign(&chain, tx(now));
    let mut parts: Vec<String> = jws.split('.').map(str::to_owned).collect();
    let mut payload: serde_json::Value = serde_json::from_slice(&b64(&parts[1]).unwrap()).unwrap();
    payload["productId"] = json!("p.max");
    parts[1] = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(payload.to_string());
    assert!(matches!(
        verifier(&chain).transaction(&parts.join("."), now),
        Err(AppleError::BadSignature)
    ));
}

#[test]
fn another_apps_transaction_is_refused() {
    let chain = good_chain();
    let now = now();
    let mut other = tx(now);
    other["bundleId"] = json!("com.someone.else");
    assert!(matches!(
        verifier(&chain).transaction(&sign(&chain, other), now),
        Err(AppleError::WrongBundle)
    ));
}

#[test]
fn garbage_is_malformed() {
    let chain = good_chain();
    for junk in ["", "a.b", "a.b.c", "a.b.c.d"] {
        assert!(matches!(
            verifier(&chain).verify(junk),
            Err(AppleError::Malformed)
        ));
    }
}

#[test]
fn a_refund_and_a_lapsed_period_are_states() {
    let chain = good_chain();
    let now = now();
    let mut refunded = tx(now);
    refunded["revocationDate"] = json!(now.timestamp_millis());
    assert_eq!(
        verifier(&chain)
            .transaction(&sign(&chain, refunded), now)
            .unwrap()
            .state,
        StoreState::Refunded
    );
    let mut lapsed = tx(now);
    lapsed["expiresDate"] = json!((now - Duration::days(1)).timestamp_millis());
    assert_eq!(
        verifier(&chain)
            .transaction(&sign(&chain, lapsed), now)
            .unwrap()
            .state,
        StoreState::Expired
    );
}

#[test]
fn a_free_trial_offer_is_a_trial() {
    let chain = good_chain();
    let now = now();
    let mut trial = tx(now);
    trial["offerType"] = json!(1);
    trial["offerDiscountType"] = json!("FREE_TRIAL");
    assert!(
        verifier(&chain)
            .transaction(&sign(&chain, trial), now)
            .unwrap()
            .trial
    );
    let mut paid_intro = tx(now);
    paid_intro["offerType"] = json!(1);
    paid_intro["offerDiscountType"] = json!("PAY_AS_YOU_GO");
    assert!(
        !verifier(&chain)
            .transaction(&sign(&chain, paid_intro), now)
            .unwrap()
            .trial
    );
}

#[test]
fn a_notification_carries_its_id_and_the_state_its_type_forces() {
    let chain = good_chain();
    let now = now();
    let inner = sign(&chain, tx(now));
    let outer = sign(
        &chain,
        json!({
            "notificationType": "REFUND", "notificationUUID": "uuid-1",
            "signedDate": (now + Duration::hours(1)).timestamp_millis(),
            "data": {"bundleId": BUNDLE, "environment": "Sandbox", "signedTransactionInfo": inner},
        }),
    );
    let (id, facts) = verifier(&chain).notification(&outer, now).unwrap();
    assert_eq!(id, "uuid-1");
    assert_eq!(facts.state, StoreState::Refunded);
    assert_eq!(
        facts.event_at.timestamp_millis(),
        (now + Duration::hours(1)).timestamp_millis()
    );
}

#[test]
fn a_notification_for_another_bundle_is_refused() {
    let chain = good_chain();
    let now = now();
    let outer = sign(
        &chain,
        json!({
            "notificationType": "SUBSCRIBED", "notificationUUID": "uuid-2",
            "signedDate": now.timestamp_millis(),
            "data": {"bundleId": "com.someone.else", "signedTransactionInfo": sign(&chain, tx(now))},
        }),
    );
    assert!(matches!(
        verifier(&chain).notification(&outer, now),
        Err(AppleError::WrongBundle)
    ));
}

#[test]
fn the_pinned_root_is_apples() {
    let root = X509::from_der(APPLE_ROOT_CA_G3).unwrap();
    let fingerprint = root.digest(MessageDigest::sha256()).unwrap();
    let hex: String = fingerprint
        .iter()
        .map(|byte| format!("{byte:02X}"))
        .collect();
    assert_eq!(
        hex,
        "63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179"
    );
}
