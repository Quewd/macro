use std::collections::HashSet;

use super::*;

#[test]
fn all_topic_names_is_non_empty_and_unique() {
    let names = all_topic_names();
    assert!(!names.is_empty());

    let unique: HashSet<_> = names.iter().collect();
    assert_eq!(
        unique.len(),
        names.len(),
        "duplicate topic names: {names:?}"
    );
}

#[test]
fn all_topic_names_includes_declared_topics() {
    assert!(all_topic_names().contains(&QuewdExampleTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdDocumentsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdSoupRealtimeTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdProjectsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdInitiativesTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdPropertiesTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdTeamsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdChannelsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdMessagesTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdChannelTimelineTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdBotsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdCallsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdCallNotificationsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdWebhooksTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdMentionsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdNotificationsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdChatsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdAgentSessionsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdAgentSessionLifecycleTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdDatabasesTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdFormsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdUsersTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdPasswordsTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdPasswordVaultTopic::TOPIC_STR));
    assert!(all_topic_names().contains(&QuewdTimeEntriesTopic::TOPIC_STR));
}
