use quewd_service_urls::AppServiceUrl;

pub(crate) static INVITE_USER_SUBJECT: &str = "Invitation to Quewd";

/// The app origin the invite links to: [`AppServiceUrl`], which a deployment
/// sets with `OVERRIDE_APP_SERVICE_URL`.
pub(crate) fn app_origin() -> anyhow::Result<String> {
    Ok(AppServiceUrl::new()?
        .as_str()
        .trim_end_matches('/')
        .to_owned())
}

/// Builds the user invite message, linking to `app_origin`.
pub(crate) fn build_user_invite_message(org_name: &str, app_origin: &str) -> String {
    let result = include_str!("../templates/invite_user.html");

    let result = result.replace("{APP_ORIGIN}", app_origin);
    result.replace("{ORG_NAME}", &html_escape::encode_text(org_name))
}

#[cfg(test)]
mod test;
