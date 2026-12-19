use quewd_db_migrator::QUEWD_DB_MIGRATIONS;
use quewd_user_id::user_id::QuewdUserIdStr;
use sqlx::{Pool, Postgres};

use crate::domain::models::VoiceVocabulary;
use crate::domain::ports::VoiceVocabularyRepo;
use crate::outbound::pg_voice_vocabulary_repo::PgVoiceVocabularyRepo;

fn user(id: &str) -> QuewdUserIdStr<'_> {
    QuewdUserIdStr::parse_from_str(id).expect("valid user id")
}

#[sqlx::test(
    migrator = "QUEWD_DB_MIGRATIONS",
    fixtures(path = "../../../fixtures", scripts("vocabulary_users"))
)]
async fn stores_replaces_and_reads_the_vocabulary(pool: Pool<Postgres>) {
    let repo = PgVoiceVocabularyRepo::new(pool);
    let user_id = user("macro|vocabulary@test.com");

    assert_eq!(repo.get(&user_id).await.unwrap(), Some(None));

    let first = VoiceVocabulary {
        dictionary: "Quewd".into(),
        snippets: "my email => me@example.com".into(),
    };
    assert!(repo.set(&user_id, &first).await.unwrap());
    assert_eq!(repo.get(&user_id).await.unwrap(), Some(Some(first)));

    let second = VoiceVocabulary {
        dictionary: "Quewd\nKubernetes".into(),
        snippets: String::new(),
    };
    assert!(repo.set(&user_id, &second).await.unwrap());
    assert_eq!(repo.get(&user_id).await.unwrap(), Some(Some(second)));
}

#[sqlx::test(migrator = "QUEWD_DB_MIGRATIONS")]
async fn a_missing_user_reads_and_writes_nothing(pool: Pool<Postgres>) {
    let repo = PgVoiceVocabularyRepo::new(pool);
    let user_id = user("macro|nobody@test.example.com");

    assert_eq!(repo.get(&user_id).await.unwrap(), None);
    assert!(
        !repo
            .set(&user_id, &VoiceVocabulary::default())
            .await
            .unwrap()
    );
}
