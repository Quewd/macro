use std::collections::HashSet;
use std::path::PathBuf;

use super::*;

fn session(source: Source, id: &str, cwd: &str) -> SessionSummary {
    SessionSummary {
        source,
        id: id.to_owned(),
        title: id.to_owned(),
        project: "app".to_owned(),
        cwd: cwd.to_owned(),
        started_in: "terminal".to_owned(),
        last_activity_ms: 0,
        working: false,
        alive: false,
        path: PathBuf::new(),
    }
}

#[test]
fn only_the_newest_session_of_a_running_agent_in_its_folder_is_alive() {
    let mut sessions = vec![
        session(Source::ClaudeCode, "newest", "/w/app"),
        session(Source::ClaudeCode, "older", "/w/app"),
        session(Source::Codex, "codex", "/w/app"),
        session(Source::ClaudeCode, "elsewhere", "/w/other"),
    ];
    let running = HashSet::from([(Source::ClaudeCode, "/w/app".to_owned())]);
    mark(&mut sessions, &running);
    let alive: Vec<&str> = sessions
        .iter()
        .filter(|s| s.alive)
        .map(|s| s.id.as_str())
        .collect();
    assert_eq!(alive, ["newest"]);
}

#[test]
fn reads_lsof_folders_for_agent_pids_only() {
    let agents = [
        ("10".to_owned(), Source::ClaudeCode),
        ("20".to_owned(), Source::Codex),
    ];
    let output = "p10\nfcwd\nn/w/app\np20\nfcwd\nn/w/other\np30\nfcwd\nn/w/ignored\n";
    let folders = folders_from_lsof(output, &agents);
    assert_eq!(
        folders,
        HashSet::from([
            (Source::ClaudeCode, "/w/app".to_owned()),
            (Source::Codex, "/w/other".to_owned()),
        ])
    );
}
