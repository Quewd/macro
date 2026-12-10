use quewd_service_urls::{AppServiceUrl, macro_env::Environment};

pub(crate) static INVITE_USER_SUBJECT: &str = "Invitation to Quewd";

/// The app origin the invite links to: [`AppServiceUrl`] (override with
/// `OVERRIDE_APP_SERVICE_URL`) for `prod` and `dev`; other environments keep
/// their `<environment>.macro.com` host until the domain move.
pub(crate) fn app_origin(environment: &str) -> String {
    let env = match environment {
        "prod" => Environment::Production,
        "dev" => Environment::Develop,
        other => return format!("https://{other}.macro.com"),
    };
    AppServiceUrl::new_for_environment(env)
        .unwrap_or_else(|_| AppServiceUrl::default_for_environment(env))
        .as_str()
        .trim_end_matches('/')
        .to_string()
}

/// Builds the user invite message, linking to `app_origin`.
pub(crate) fn build_user_invite_message(org_name: &str, app_origin: &str) -> String {
    let result = include_str!("../templates/invite_user.html");

    let result = result.replace("{APP_ORIGIN}", app_origin);
    result.replace("{ORG_NAME}", &html_escape::encode_text(org_name))
}

#[cfg(test)]
mod test;
