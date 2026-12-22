#[path = "build_checks/hosted_release.rs"]
mod hosted_release;

fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        // Android needs cdylib, so Cargo also emits an unused iOS dylib. CallKit's
        // Swift package is linked by Xcode into the final app, not by Cargo.
        // Defer only this symbol in the dylib; the shipped staticlib/app link
        // still requires Xcode to supply the real implementation.
        println!("cargo:rustc-link-arg-cdylib=-Wl,-U,_init_plugin_call_kit");
    }

    println!("cargo:rerun-if-changed=.macro-tauri-env");
    println!("cargo:rerun-if-changed=../../dist/bundle-manifest.json");
    println!("cargo:rerun-if-env-changed=TAURI_CONFIG");
    println!("cargo:rerun-if-env-changed=QUEWD_BUNDLE_UPDATE_BASE_URL");
    // Old name, still read so existing release environments keep working.
    println!("cargo:rerun-if-env-changed=MACRO_BUNDLE_UPDATE_BASE_URL");

    let contents = std::fs::read_to_string(".macro-tauri-env").unwrap_or_default();
    let raw_app_env = contents.trim();

    // A missing or blank file falls back to the safe `production` default;
    // any other content must be a valid environment name.
    let app_env = match raw_app_env {
        "" => "production",
        other => other,
    };

    match app_env {
        "development" | "production" => {
            println!("cargo:rustc-env=QUEWD_TAURI_APP_ENV={app_env}");
        }
        other => {
            panic!(".macro-tauri-env must contain `development` or `production`, found `{other}`");
        }
    }

    let hosted = builds_hosted_app();
    let embedded_bundle_build = match read_embedded_bundle_build() {
        // Nothing is embedded; a leftover `dist` says nothing about this build.
        _ if hosted => 0,
        Ok(bundle_build) => bundle_build,
        Err(error) if app_env == "production" => {
            panic!("{error}");
        }
        Err(error) => {
            println!("cargo:warning={error}; falling back to embedded bundle build 0");
            0
        }
    };
    println!("cargo:rustc-env=QUEWD_EMBEDDED_BUNDLE_BUILD={embedded_bundle_build}");
    // Empty when the manifest names no commit; the updater then sends none.
    let embedded_bundle_git_sha = if hosted {
        String::new()
    } else {
        read_embedded_bundle_git_sha().unwrap_or_default()
    };
    println!("cargo:rustc-env=QUEWD_EMBEDDED_BUNDLE_GIT_SHA={embedded_bundle_git_sha}");
    // Settings shows this as the app's build date. It stays fixed for the
    // binary; OTA bundles replace the JavaScript, not this value.
    let native_build_time_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("system clock is before the Unix epoch")
        .as_millis();
    println!("cargo:rustc-env=QUEWD_NATIVE_BUILD_TIME_MS={native_build_time_ms}");
    // The hosted app has no bundle to replace; an update would only reload the
    // live page under the person using it.
    if !hosted
        && let Ok(bundle_update_base_url) = std::env::var("QUEWD_BUNDLE_UPDATE_BASE_URL")
            .or_else(|_| std::env::var("MACRO_BUNDLE_UPDATE_BASE_URL"))
    {
        let bundle_update_base_url = bundle_update_base_url.trim();
        if !bundle_update_base_url.is_empty() {
            println!("cargo:rustc-env=QUEWD_BUNDLE_UPDATE_BASE_URL={bundle_update_base_url}");
        }
    }

    tauri_build::build()
}

/// Whether the Tauri CLI's merged config points the app at the live site
/// (`desktop-cef/tauri.release.conf.json`) instead of a built `dist`. Any other
/// address is a mistake: that origin would get the app's native commands.
fn builds_hosted_app() -> bool {
    // Must match `HOSTED_APP_URL` in src/hosted_app.rs.
    const HOSTED_APP_URL: &str = "https://quewd.com/app/";
    let Ok(config) = std::env::var("TAURI_CONFIG") else {
        return false;
    };
    let config: serde_json::Value =
        serde_json::from_str(&config).expect("TAURI_CONFIG must be JSON");
    match config["build"]["frontendDist"].as_str() {
        Some(HOSTED_APP_URL) => {
            let profile = std::env::var("PROFILE").unwrap_or_default();
            if let Err(error) = hosted_release::check(&config, &profile) {
                panic!("{error}");
            }
            true
        }
        Some(other) if other.contains("://") => {
            panic!("build.frontendDist may only be {HOSTED_APP_URL}, found {other}")
        }
        _ => false,
    }
}

const EMBEDDED_BUNDLE_MANIFEST: &str = "../../dist/bundle-manifest.json";

fn read_embedded_bundle_manifest() -> Result<serde_json::Value, String> {
    let path = EMBEDDED_BUNDLE_MANIFEST;
    let contents =
        std::fs::read_to_string(path).map_err(|e| format!("failed to read {path}: {e}"))?;
    serde_json::from_str::<serde_json::Value>(&contents)
        .map_err(|e| format!("failed to parse {path}: {e}"))
}

/// The commit the embedded bundle was built from, if its manifest records one.
fn read_embedded_bundle_git_sha() -> Option<String> {
    read_embedded_bundle_manifest()
        .ok()?
        .get("gitSha")?
        .as_str()
        .map(str::to_owned)
}

fn read_embedded_bundle_build() -> Result<u64, String> {
    let path = EMBEDDED_BUNDLE_MANIFEST;
    let manifest = read_embedded_bundle_manifest()?;
    manifest
        .get("bundleBuild")
        .and_then(|value| value.as_u64())
        .ok_or_else(|| format!("{path} missing unsigned integer bundleBuild"))
}
