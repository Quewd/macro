//! A marketplace order notice: the site tells a buyer or seller something
//! about one of their orders (a requirements reminder, a missing brief).
use notification::domain::models::queue_message::EmailContent;
use notification::domain::models::{NotificationExtEmail, RateLimitConfig, RateLimitKey};

use super::*;

/// What an order notice says and the order page it opens.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct OrderNoticeMetadata {
    /// The order.
    pub order_id: Uuid,
    /// The notice key it was sent under (e.g. `brief-reminder:24h`), one per
    /// order and key.
    pub key: String,
    /// Title, also the email subject.
    pub title: String,
    /// One or two sentences.
    pub body: String,
    /// The order page, absolute (the email links to it).
    pub url: String,
}

impl Notification for OrderNoticeMetadata {
    const TYPE_NAME: &'static str = "order_notice";
}

impl NotificationTitle for OrderNoticeMetadata {
    fn format_title(&self, _sender: Option<QuewdUserIdStr<'_>>) -> Result<String, Report> {
        Ok(self.title.clone())
    }

    fn format_body(&self, _sender: Option<QuewdUserIdStr<'_>>) -> Result<String, Report> {
        Ok(self.body.clone())
    }
}

impl NotificationExtIos for OrderNoticeMetadata {
    type NotifData = PushNotificationData;

    fn collapse_key(&self, _entity: &Entity<'_>) -> NotifCollapseKey {
        NotifCollapseKey::new(Self::TYPE_NAME)
            .append(&self.order_id.to_string())
            .append(&self.key)
    }

    fn as_apns<'a>(
        &self,
        sender: Option<QuewdUserIdStr<'a>>,
        _entity: &Entity<'_>,
        id: Uuid,
    ) -> Option<APNSPushNotification<Self::NotifData>> {
        alert_apns(self, sender, id, None).ok()
    }
}

impl NotificationExtEmail for OrderNoticeMetadata {
    fn format_email(&self) -> EmailContent {
        let title = html_escape::encode_text(&self.title);
        let body = html_escape::encode_text(&self.body);
        let url = html_escape::encode_double_quoted_attribute(&self.url);
        let html = format!(
            r#"<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a">
<h1 style="font-size:20px;line-height:1.3;margin:0 0 12px">{title}</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 20px">{body}</p>
<a href="{url}" style="display:inline-block;background:#089DEF;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:12px">Open the order</a>
</div>"#
        );
        let mut email = EmailContent::new(self.title.clone(), html);
        email.text = Some(format!("{}\n\n{}\n\n{}", self.title, self.body, self.url));
        email
    }

    fn rate_limit_config() -> RateLimitConfig {
        // Each (order, key) is sent once by the sender; this only stops a
        // runaway loop from flooding one inbox.
        RateLimitConfig {
            max_count: 5,
            window: std::time::Duration::from_secs(60 * 60),
        }
    }

    fn rate_limit_key(&self) -> RateLimitKey {
        RateLimitKey::builder(&Self::TYPE_NAME)
            .append(&self.order_id.to_string())
            .append(&self.key)
            .finish()
    }
}
