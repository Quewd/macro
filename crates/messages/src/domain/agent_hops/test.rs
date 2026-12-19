use super::*;

use quewd_user_id::cowlike::CowLike as _;
use quewd_user_id::user_id::QuewdUserIdStr;

#[test]
fn bots_answering_each_other_count_one_hop_per_turn_since_the_last_person() {
    let person = ChannelSender::new_from_user(
        QuewdUserIdStr::parse_from_str("macro|hops@quewd.com")
            .expect("a valid user id")
            .into_owned(),
    );
    let quewd_ai = ChannelSender::new_from_bot(bot_id::MACRO_NEW_BOT_ID);
    let cursor = ChannelSender::new_from_bot(bot_id::CURSOR_BOT_ID);
    let thread = [
        cursor.clone(),
        person.clone(),
        quewd_ai.clone(),
        quewd_ai.clone(),
        cursor.clone(),
        quewd_ai.clone(),
        cursor.clone(),
    ];
    assert_eq!(agent_hops(thread[..2].iter()), 0);
    assert_eq!(agent_hops(thread[..4].iter()), 1);
    assert_eq!(agent_hops(thread[..5].iter()), 2);
    assert_eq!(agent_hops(thread[..6].iter()), 3);
    assert_eq!(agent_hops(thread.iter()), 4);
    assert_eq!(agent_hops([cursor].iter()), 1);
}
