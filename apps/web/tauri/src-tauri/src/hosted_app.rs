//! The release desktop app shows the live site as its own page instead of a
//! copy of it: `build.frontendDist` is the site's address
//! (`desktop-cef/tauri.release.conf.json`). Tauri then treats that origin as
//! the app's own, so it answers native commands; the navigation policy keeps
//! the window on the app's page (`MacroNavigationPlugin::with_hosted_app`).

use tauri::utils::config::FrontendDist;
use url::Url;

/// The only address a build may use. `build.rs` refuses any other.
pub(crate) const HOSTED_APP_URL: &str = "https://quewd.com/app/";

/// The app's page when this build shows the live site, or `None` when it
/// carries its own copy.
pub(crate) fn page(frontend_dist: Option<&FrontendDist>) -> Option<Url> {
    match frontend_dist {
        Some(FrontendDist::Url(url)) if url.as_str() == HOSTED_APP_URL => Some(url.clone()),
        _ => None,
    }
}

/// What the hosted app may do beyond `capabilities/`: native requests to the
/// live site. Kept out of that folder, whose files apply to every build.
pub(crate) const CAPABILITY: &str = include_str!("../hosted-app-capability.json");
