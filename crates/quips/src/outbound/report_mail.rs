//! Tells support about each report by email, one email per report.

use ses_client::SesClient;

use crate::domain::models::ReportNotice;

#[cfg(test)]
mod test;

/// Where reports go: `support@` the site's own host.
pub fn support_address() -> String {
    format!("{}@{}", "support", "quewd.com")
}

/// The subject and HTML body of the email for one report. `origin` is the
/// app address the quip link points into.
pub fn report_email(notice: &ReportNotice, origin: &str) -> (String, String) {
    let esc = |text: &str| html_escape::encode_text(text).into_owned();
    let link = format!(
        "{}/app/quips/post/{}",
        origin.trim_end_matches('/'),
        notice.quip_id
    );
    let reason = if notice.reason.is_empty() {
        "(none given)"
    } else {
        &notice.reason
    };
    let subject = format!("Quips report: a quip by @{}", notice.author_handle);
    let html = format!(
        "<p>A quip was reported.</p>\
         <p>Reporter account: {reporter}<br>\
         Written by: @{author}<br>\
         Reason: {reason}<br>\
         Link: <a href=\"{link}\">{link}</a></p>\
         <p>Quip: {excerpt}</p>",
        reporter = esc(&notice.reporter_user_id),
        author = esc(&notice.author_handle),
        reason = esc(reason),
        link = esc(&link),
        excerpt = esc(&notice.excerpt),
    );
    (subject, html)
}

/// Emails `notice` to support. A failure is logged, never returned: a report
/// that was stored stays stored.
pub async fn send_report(mail: &SesClient, notice: &ReportNotice) {
    let origin = match SesClient::app_origin() {
        Ok(origin) => origin,
        Err(error) => {
            tracing::error!(?error, quip = %notice.quip_id, "report email: no app origin");
            return;
        }
    };
    send_report_with_origin(mail, notice, &origin).await;
}

async fn send_report_with_origin(mail: &SesClient, notice: &ReportNotice, origin: &str) {
    let (subject, html) = report_email(notice, origin);
    if let Err(error) = mail.send_email(&support_address(), &subject, &html).await {
        tracing::error!(?error, quip = %notice.quip_id, "report email was not sent");
    }
}
