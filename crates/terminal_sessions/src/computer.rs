//! The Quewd helpers paired on this computer, so the app picks an agent that
//! runs here (not on another Mac) and runs the same program as the session.
//!
//! Read from quewd-desktop's profiles (`~/.quewd-desktop/profiles/*.toml`):
//! each names its harness id and the adapter it runs. Only those two fields
//! are read; credentials in the same files are never touched or served.

use std::path::Path;

use serde::{Deserialize, Serialize};

/// Which program a paired helper runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Runs {
    /// `claude-agent-acp`: Claude Code.
    ClaudeCode,
    /// `codex-acp`: Codex.
    Codex,
    /// `hermes acp`: Hermes.
    Hermes,
}

/// One paired helper on this computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Helper {
    /// The Quewd harness id it is paired as.
    pub harness_id: String,
    /// What it runs.
    pub runs: Runs,
}

#[derive(Deserialize)]
struct Profile {
    harness: Option<HarnessSection>,
    credentials: Option<CredentialsSection>,
}

#[derive(Deserialize)]
struct HarnessSection {
    command: Option<String>,
    #[serde(default)]
    args: Vec<String>,
}

#[derive(Deserialize)]
struct CredentialsSection {
    harness_id: Option<String>,
}

/// What a helper's command and arguments run.
pub fn runs(command: &str, args: &[String]) -> Option<Runs> {
    let program = Path::new(command).file_name()?.to_str()?;
    match program {
        "claude-agent-acp" | "claude-code-acp" => Some(Runs::ClaudeCode),
        "codex-acp" => Some(Runs::Codex),
        "hermes-acp" => Some(Runs::Hermes),
        "hermes" if args.first().map(String::as_str) == Some("acp") => Some(Runs::Hermes),
        _ => None,
    }
}

/// One profile's helper, if it is paired and runs a known program.
pub fn helper(profile: &str) -> Option<Helper> {
    let profile: Profile = toml::from_str(profile).ok()?;
    let harness = profile.harness?;
    Some(Helper {
        runs: runs(harness.command.as_deref()?, &harness.args)?,
        harness_id: profile.credentials?.harness_id?,
    })
}

/// Every paired helper under `home`.
pub fn helpers(home: &Path) -> Vec<Helper> {
    let Ok(entries) = std::fs::read_dir(home.join(".quewd-desktop/profiles")) else {
        return Vec::new();
    };
    entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "toml"))
        .filter_map(|path| std::fs::read_to_string(path).ok())
        .filter_map(|text| helper(&text))
        .collect()
}

#[cfg(test)]
mod test;
