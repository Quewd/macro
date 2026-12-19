use chrono::{DateTime, Utc};
use quewd_user_id::user_id::QuewdUserIdStr;
use rootcause::Report;

pub trait SystemTime: Send + Sync + 'static {
    fn now(&self) -> DateTime<Utc>;
}

pub trait LastOnlineRepo: Send + Sync + 'static {
    fn set_last_online(
        &self,
        user: QuewdUserIdStr<'_>,
        now: DateTime<Utc>,
    ) -> impl Future<Output = Result<(), Report>> + Send;

    fn get_last_online(
        &self,
        user: QuewdUserIdStr<'_>,
    ) -> impl Future<Output = Result<Option<DateTime<Utc>>, Report>> + Send;
}
