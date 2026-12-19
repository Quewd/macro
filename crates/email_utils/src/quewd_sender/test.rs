use super::is_quewd_notification_sender;

#[test]
fn matches_every_environment_prefix() {
    assert!(is_quewd_notification_sender(
        "no-reply@notification.quewd.com"
    ));
    assert!(is_quewd_notification_sender(
        "no-reply-dev@notification.quewd.com"
    ));
    assert!(is_quewd_notification_sender(
        "no-reply-local@notification.quewd.com"
    ));
}

#[test]
fn is_case_and_whitespace_insensitive() {
    assert!(is_quewd_notification_sender(
        "No-Reply@Notification.Macro.COM"
    ));
    assert!(is_quewd_notification_sender(
        "  no-reply@notification.quewd.com\n"
    ));
}

#[test]
fn rejects_other_quewd_and_lookalike_domains() {
    assert!(!is_quewd_notification_sender("teo@quewd.com"));
    assert!(!is_quewd_notification_sender("no-reply@quewd.com"));
    assert!(!is_quewd_notification_sender(
        "no-reply@sub.notification.quewd.com"
    ));
    assert!(!is_quewd_notification_sender(
        "no-reply@notification.quewd.com.evil.example"
    ));
    assert!(!is_quewd_notification_sender(
        "no-reply@notification-macro.com"
    ));
    assert!(!is_quewd_notification_sender("notification.quewd.com"));
    assert!(!is_quewd_notification_sender(""));
}
