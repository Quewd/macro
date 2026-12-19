use std::path::PathBuf;

use super::LocalE2eConfig;

#[test]
fn explicit_environment_file_is_loaded() {
    let env_file = std::env::temp_dir().join(format!(
        "macro-local-e2e-config-test-{}.env",
        std::process::id()
    ));
    std::fs::write(&env_file, "LOCAL_E2E_CONFIG_TEST=instance\n").unwrap();

    let config =
        LocalE2eConfig::from_repo_root_and_env_file(PathBuf::from("/unused"), env_file.clone())
            .unwrap();
    std::fs::remove_file(env_file).unwrap();

    assert_eq!(config.get("LOCAL_E2E_CONFIG_TEST"), Some("instance"));
}

#[test]
fn quewd_key_falls_back_to_its_previous_quewd_name() {
    let env_file = std::env::temp_dir().join(format!(
        "quewd-local-e2e-config-legacy-test-{}.env",
        std::process::id()
    ));
    std::fs::write(
        &env_file,
        "MACRO_LOCAL_E2E_LEGACY_ONLY=old\nQUEWD_LOCAL_E2E_BOTH=new\nQUEWD_LOCAL_E2E_BOTH=old\n",
    )
    .unwrap();

    let config =
        LocalE2eConfig::from_repo_root_and_env_file(PathBuf::from("/unused"), env_file.clone())
            .unwrap();
    std::fs::remove_file(env_file).unwrap();

    assert_eq!(config.get("QUEWD_LOCAL_E2E_LEGACY_ONLY"), Some("old"));
    assert_eq!(config.get("QUEWD_LOCAL_E2E_BOTH"), Some("new"));
    assert_eq!(config.get("QUEWD_LOCAL_E2E_MISSING"), None);
}
