use std::sync::Mutex;

use super::*;
use crate::domain::microsoft::token::MicrosoftTokenCipherError;

const OWNER: Uuid = Uuid::from_u128(7);
const ADDRESS: &str = "someone@example.com";
const PASSWORD: &str = "abcd-efgh-ijkl-mnop";

/// "Ciphertext" is the reversed bytes: enough to tell it from the plaintext.
struct FakeCipher;

#[async_trait::async_trait]
impl MicrosoftTokenCipher for FakeCipher {
    async fn encrypt(
        &self,
        _owner: &str,
        _email: &str,
        token: MicrosoftRefreshToken,
    ) -> Result<EncryptedMicrosoftToken, MicrosoftTokenCipherError> {
        Ok(envelope(token.as_str().bytes().rev().collect()))
    }

    async fn decrypt(
        &self,
        _owner: &str,
        _email: &str,
        envelope: &EncryptedMicrosoftToken,
    ) -> Result<MicrosoftRefreshToken, MicrosoftTokenCipherError> {
        let bytes: Vec<u8> = envelope
            .refresh_token_ciphertext
            .iter()
            .rev()
            .copied()
            .collect();
        Ok(MicrosoftRefreshToken::new(
            String::from_utf8(bytes).map_err(|_| MicrosoftTokenCipherError::MalformedPlaintext)?,
        ))
    }
}

fn envelope(ciphertext: Vec<u8>) -> EncryptedMicrosoftToken {
    EncryptedMicrosoftToken {
        refresh_token_ciphertext: ciphertext,
        encrypted_data_key: vec![1],
        nonce: vec![2; 12],
        encryption_version: 1,
        kms_key_id: "key".into(),
    }
}

fn facts(reconnecting: bool, inboxes: i64) -> InboxConnectionFacts {
    InboxConnectionFacts {
        professional: false,
        accessible_inboxes: inboxes,
        reconnecting,
    }
}

const IP: &str = "203.0.113.7";

/// Counts checks still held against the limit, like the shared counters.
#[derive(Default)]
struct FakeChecks {
    max: usize,
    counted: Mutex<usize>,
}

#[async_trait::async_trait]
impl IcloudCheckLimit for FakeChecks {
    async fn admit(&self, _: Uuid, _: &str) -> Result<IcloudCheckTicket, IcloudAuthError> {
        let mut counted = self.counted.lock().unwrap();
        if *counted >= self.max {
            return Err(IcloudAuthError::TooManyAttempts {
                retry_at: chrono::Utc::now(),
            });
        }
        *counted += 1;
        Ok(IcloudCheckTicket::default())
    }

    async fn forgive(&self, _: IcloudCheckTicket) {
        *self.counted.lock().unwrap() -= 1;
    }
}

fn service(
    repo: MockIcloudGrantRepository,
    verifier: MockIcloudLoginVerifier,
    enabled: bool,
) -> IcloudAuthService<MockIcloudGrantRepository, MockIcloudLoginVerifier> {
    limited_service(
        repo,
        verifier,
        enabled,
        Arc::new(FakeChecks {
            max: 100,
            ..Default::default()
        }),
    )
}

fn limited_service(
    repo: MockIcloudGrantRepository,
    verifier: MockIcloudLoginVerifier,
    enabled: bool,
    checks: Arc<FakeChecks>,
) -> IcloudAuthService<MockIcloudGrantRepository, MockIcloudLoginVerifier> {
    IcloudAuthService::new(repo, verifier, Arc::new(FakeCipher), checks, enabled)
}

#[tokio::test]
async fn refused_passwords_run_out_of_checks_before_icloud_is_asked_again() {
    let checks = Arc::new(FakeChecks {
        max: 3,
        ..Default::default()
    });
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_connection_facts()
        .returning(|_, _| Ok(facts(false, 0)));
    repo.expect_store().returning(|_, _, _, _, _| Ok(()));
    let mut verifier = MockIcloudLoginVerifier::new();
    // Two accepted checks and one outage do not count; three refusals do.
    let mut answers = vec![
        Ok(()),
        Err(IcloudAuthError::Unavailable),
        Ok(()),
        Err(IcloudAuthError::Rejected),
        Err(IcloudAuthError::Rejected),
        Err(IcloudAuthError::Rejected),
    ]
    .into_iter();
    verifier
        .expect_verify()
        .times(6)
        .returning(move |_| answers.next().unwrap());
    let service = limited_service(repo, verifier, true, checks.clone());

    for _ in 0..6 {
        let _ = service.connect(OWNER, IP, ADDRESS, PASSWORD).await;
    }
    assert_eq!(*checks.counted.lock().unwrap(), 3);
    // The seventh check is refused here; iCloud is not asked (times(6)).
    assert!(matches!(
        service.connect(OWNER, IP, ADDRESS, PASSWORD).await,
        Err(IcloudAuthError::TooManyAttempts { .. })
    ));
}

#[tokio::test]
async fn a_password_icloud_refuses_stores_nothing() {
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_connection_facts()
        .returning(|_, _| Ok(facts(false, 0)));
    repo.expect_store().never();
    let mut verifier = MockIcloudLoginVerifier::new();
    verifier
        .expect_verify()
        .times(1)
        .returning(|_| Err(IcloudAuthError::Rejected));

    let result = service(repo, verifier, true)
        .connect(OWNER, IP, ADDRESS, "wxyz-wxyz-wxyz-wxyz")
        .await;
    assert!(matches!(result, Err(IcloudAuthError::Rejected)));
}

#[tokio::test]
async fn an_accepted_password_is_stored_only_as_ciphertext() {
    type Saved = (Uuid, String, Uuid, Vec<u8>);
    let stored: Arc<Mutex<Option<Saved>>> = Arc::new(Mutex::new(None));
    let saved = stored.clone();
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_connection_facts()
        .returning(|_, _| Ok(facts(false, 0)));
    repo.expect_store()
        .times(1)
        .returning(move |owner, email, attempt, _, envelope| {
            *saved.lock().expect("lock") = Some((
                owner,
                email.to_owned(),
                attempt,
                envelope.refresh_token_ciphertext.clone(),
            ));
            Ok(())
        });
    let mut verifier = MockIcloudLoginVerifier::new();
    verifier.expect_verify().times(1).returning(|_| Ok(()));

    let attempt = service(repo, verifier, true)
        .connect(OWNER, IP, " SomeOne@Example.com ", PASSWORD)
        .await
        .expect("connects");
    let (owner, email, stored_attempt, ciphertext) =
        stored.lock().expect("lock").take().expect("stored");
    assert_eq!(
        (owner, email.as_str(), stored_attempt),
        (OWNER, ADDRESS, attempt)
    );
    assert!(!String::from_utf8_lossy(&ciphertext).contains(PASSWORD));
}

#[tokio::test]
async fn a_new_connection_waits_for_the_deployment_switch() {
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_connection_facts()
        .returning(|_, _| Ok(facts(false, 0)));
    repo.expect_store().never();
    let mut verifier = MockIcloudLoginVerifier::new();
    verifier.expect_verify().never();
    assert!(matches!(
        service(repo, verifier, false)
            .connect(OWNER, IP, ADDRESS, PASSWORD)
            .await,
        Err(IcloudAuthError::NotConfigured)
    ));
}

#[tokio::test]
async fn a_reconnect_is_allowed_while_new_connections_are_off() {
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_connection_facts()
        .returning(|_, _| Ok(facts(true, 5)));
    repo.expect_store()
        .times(1)
        .returning(|_, _, _, _, _| Ok(()));
    let mut verifier = MockIcloudLoginVerifier::new();
    verifier.expect_verify().returning(|_| Ok(()));
    service(repo, verifier, false)
        .connect(OWNER, IP, ADDRESS, PASSWORD)
        .await
        .expect("reconnects");
}

#[tokio::test]
async fn past_the_free_limit_needs_a_subscription_before_icloud_is_asked() {
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_connection_facts()
        .returning(|_, _| Ok(facts(false, 100)));
    repo.expect_store().never();
    let mut verifier = MockIcloudLoginVerifier::new();
    verifier.expect_verify().never();
    assert!(matches!(
        service(repo, verifier, true)
            .connect(OWNER, IP, ADDRESS, PASSWORD)
            .await,
        Err(IcloudAuthError::PaymentRequired)
    ));
}

#[tokio::test]
async fn a_malformed_login_is_refused_before_anything_else() {
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_connection_facts().never();
    let mut verifier = MockIcloudLoginVerifier::new();
    verifier.expect_verify().never();
    assert!(matches!(
        service(repo, verifier, true)
            .connect(OWNER, IP, "not-an-address", PASSWORD)
            .await,
        Err(IcloudAuthError::InvalidLogin)
    ));
}

#[tokio::test]
async fn a_link_reads_back_its_login() {
    let mut repo = MockIcloudGrantRepository::new();
    repo.expect_active_grant().returning(|_, _, _| {
        Ok(StoredIcloudGrant {
            owner: OWNER,
            email: ADDRESS.into(),
            envelope: envelope(PASSWORD.bytes().rev().collect()),
        })
    });
    let login = service(repo, MockIcloudLoginVerifier::new(), true)
        .login(Uuid::from_u128(1), 1, 1)
        .await
        .expect("reads");
    assert_eq!(login.address, ADDRESS);
    assert_eq!(login.password.expose(), PASSWORD);
}
