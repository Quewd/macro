use crate::domain::{
    fakes::{ADMIN_ID, FakeRepo, OUTSIDER_ID},
    models::{DEFAULT_LIMIT, MAX_LIMIT, StaffAdminError},
    ports::StaffAdminService,
};

use super::StaffAdminServiceImpl;

#[tokio::test]
async fn outsiders_are_refused_every_read() {
    let service = StaffAdminServiceImpl::new(FakeRepo::default());

    assert!(matches!(
        service.list_users(OUTSIDER_ID, None, None).await,
        Err(StaffAdminError::Forbidden)
    ));
    assert!(matches!(
        service.ai_usage(OUTSIDER_ID, None, None).await,
        Err(StaffAdminError::Forbidden)
    ));
    assert!(matches!(
        service.paypal_subscriptions(OUTSIDER_ID, None).await,
        Err(StaffAdminError::Forbidden)
    ));
}

#[tokio::test]
async fn admins_read_with_clamped_inputs() {
    let service = StaffAdminServiceImpl::new(FakeRepo::default());

    assert_eq!(
        service
            .list_users(ADMIN_ID, Some("  ada "), Some(10_000))
            .await
            .unwrap()
            .items
            .len(),
        1
    );
    service
        .list_users(ADMIN_ID, Some("   "), None)
        .await
        .unwrap();
    service.ai_usage(ADMIN_ID, Some(0), Some(0)).await.unwrap();
    service.paypal_subscriptions(ADMIN_ID, None).await.unwrap();

    let repo = &service.repo;
    assert_eq!(
        *repo.user_calls.lock().unwrap(),
        vec![(Some("ada".to_owned()), MAX_LIMIT), (None, DEFAULT_LIMIT)]
    );
    assert_eq!(*repo.usage_calls.lock().unwrap(), vec![(1, 1)]);
}
