//! Which sessions are still open in a terminal.
//!
//! Claude Code and Codex keep no lock on their transcript, so the bridge
//! looks at running processes instead: a `claude` or `codex` process whose
//! working folder is a session's folder means that folder's newest session of
//! that agent is still open. Read-only: `ps` and `lsof`, nothing else.

use std::collections::HashSet;
use std::process::Command;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::{SessionSummary, Source};

/// How long one process scan is reused.
const SCAN_FOR: Duration = Duration::from_secs(5);

/// One running agent: which one, and the folder it runs in.
pub type AgentFolder = (Source, String);

/// Marks each folder's newest session of each running agent as alive.
/// `sessions` must be newest first.
pub fn mark(sessions: &mut [SessionSummary], running: &HashSet<AgentFolder>) {
    let mut claimed: HashSet<AgentFolder> = HashSet::new();
    for session in sessions.iter_mut() {
        let key = (session.source, session.cwd.clone());
        session.alive = running.contains(&key) && claimed.insert(key);
    }
}

/// The last scan and when it ran.
type Scan = Option<(Instant, HashSet<AgentFolder>)>;

static SCAN: LazyLock<Mutex<Scan>> = LazyLock::new(|| Mutex::new(None));

/// The folders Claude Code and Codex processes run in right now.
pub fn agent_folders() -> HashSet<AgentFolder> {
    if let Ok(scan) = SCAN.lock()
        && let Some((at, folders)) = scan.as_ref()
        && at.elapsed() < SCAN_FOR
    {
        return folders.clone();
    }
    let folders = scan_processes();
    if let Ok(mut scan) = SCAN.lock() {
        *scan = Some((Instant::now(), folders.clone()));
    }
    folders
}

fn scan_processes() -> HashSet<AgentFolder> {
    let Ok(ps) = Command::new("ps").args(["-axo", "pid=,comm="]).output() else {
        return HashSet::new();
    };
    let agents: Vec<(String, Source)> = String::from_utf8_lossy(&ps.stdout)
        .lines()
        .filter_map(|line| {
            let (pid, command) = line.trim().split_once(' ')?;
            let name = command.trim().rsplit('/').next()?;
            let source = match name {
                "claude" => Source::ClaudeCode,
                "codex" => Source::Codex,
                _ => return None,
            };
            Some((pid.to_owned(), source))
        })
        .collect();
    if agents.is_empty() {
        return HashSet::new();
    }
    let pids: Vec<&str> = agents.iter().map(|(pid, _)| pid.as_str()).collect();
    let Ok(lsof) = Command::new("lsof")
        .args(["-a", "-d", "cwd", "-Fpn", "-p", &pids.join(",")])
        .output()
    else {
        return HashSet::new();
    };
    folders_from_lsof(&String::from_utf8_lossy(&lsof.stdout), &agents)
}

/// Reads `lsof -Fpn` output (`p<pid>` then `n<folder>` lines).
pub fn folders_from_lsof(output: &str, agents: &[(String, Source)]) -> HashSet<AgentFolder> {
    let mut folders = HashSet::new();
    let mut current: Option<Source> = None;
    for line in output.lines() {
        if let Some(pid) = line.strip_prefix('p') {
            current = agents
                .iter()
                .find(|(agent, _)| agent == pid)
                .map(|(_, source)| *source);
        } else if let (Some(folder), Some(source)) = (line.strip_prefix('n'), current) {
            folders.insert((source, folder.to_owned()));
        }
    }
    folders
}

#[cfg(test)]
mod test;
