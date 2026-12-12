use super::*;

fn page(changed: &[&str], removed: &[&str], token: &str, truncated: bool) -> IcloudChanges {
    IcloudChanges {
        changed: changed.iter().map(|u| (*u).to_owned()).collect(),
        removed: removed.iter().map(|u| (*u).to_owned()).collect(),
        token: token.to_owned(),
        truncated,
    }
}

#[test]
fn pages_of_a_truncated_listing_add_up_and_the_last_word_wins() {
    let mut all = page(&[], &[], "", false);
    merge_changes(&mut all, page(&["a", "b"], &["c"], "t1", true));
    assert!(all.truncated);
    merge_changes(&mut all, page(&["c", "b"], &["a"], "t2", false));
    assert_eq!(all, page(&["b", "c"], &["a"], "t2", false));
}
