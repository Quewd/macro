use crate::{ColleagueJoinedQuewd, InviteToTeamMetadata, NewEmailMetadata};
use invite_email::InviteToQuewd;
use notification::domain::models::email_notification_digest::{
    EmailBlockList, NotificationSetBuilder,
};

#[cfg(test)]
mod test;

/// define a blocklist of notification types which will never be templated into a digest email
pub fn digest_email_block_list() -> EmailBlockList {
    EmailBlockList::new::<NewEmailMetadata>()
        .append::<InviteToTeamMetadata>()
        .append::<InviteToQuewd>()
        .append::<invite_email::CallInvite>()
        .append::<ColleagueJoinedQuewd>()
}
