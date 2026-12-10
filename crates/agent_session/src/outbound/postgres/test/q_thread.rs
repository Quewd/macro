use super::*;
use crate::domain::q_thread::QThreadRepo;

#[sqlx::test(migrator = "MACRO_DB_MIGRATIONS")]
async fn q_thread_round_trips_and_is_forgotten_with_its_session(pool: PgPool) {
    let repo = test_repo(&pool);
    let bot_id = create_test_bot(&pool).await;
    let owner = user_id(OWNER);
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), None);

    let first = create_session(&repo, new_session(bot_id, None, None))
        .await
        .id;
    repo.set_user_q_thread(&owner, first).await.unwrap();
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), Some(first));

    let second = create_session(&repo, new_session(bot_id, None, None))
        .await
        .id;
    repo.set_user_q_thread(&owner, second).await.unwrap();
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), Some(second));

    AgentSessionRepo::delete(&repo, second).await.unwrap();
    assert_eq!(repo.user_q_thread(&owner).await.unwrap(), None);
}
