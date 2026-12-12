//! Claude Code, Codex and Grok sessions on this machine, read-only.
//!
//! Lists the sessions Claude Code (`~/.claude/projects/<project>/<id>.jsonl`)
//! and Codex (`~/.codex/sessions/**/rollout-*.jsonl`) record, wherever they
//! were started (a terminal, the Claude app, the Quewd app), and turns one
//! transcript into the messages, tool calls and files it read.
//!
//! Every function here only reads. Files are opened read-only; nothing is
//! created, renamed or written next to them.

#![deny(missing_docs)]

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

pub mod alive;
pub mod auth;
pub mod computer;
pub mod grok;
pub mod hermes;
pub mod http;
pub mod imports;
pub mod sends;
use serde_json::Value;

/// A transcript written to this recently counts as a session still working.
pub const WORKING_WINDOW: Duration = Duration::from_secs(120);
/// How much of a transcript's start and end the list reads.
const HEAD_BYTES: u64 = 256 * 1024;
const TAIL_BYTES: u64 = 512 * 1024;
/// How much of a transcript's end a first read covers; earlier history is
/// left out of the mirror.
pub const FIRST_READ_BYTES: u64 = 2 * 1024 * 1024;
/// How far a first read looks for the next line start.
const TEXT_SCAN_BYTES: u64 = 4 * 1024 * 1024;
/// Longest text kept per item in a mirror.
const TEXT_LIMIT: usize = 20_000;
const TITLE_LIMIT: usize = 80;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
/// Which agent recorded a session.
pub enum Source {
    /// Claude Code.
    ClaudeCode,
    /// Codex.
    Codex,
    /// Grok's desktop agent.
    Grok,
    /// ChatGPT (and its Atlas assistant), from a data export.
    ChatGpt,
    /// claude.ai, from a data export.
    ClaudeAi,
    /// grok.com chats, from a data export.
    GrokChat,
}

impl Source {
    /// `claude-code` or `codex`, as the bridge's routes name them.
    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "claude-code" => Some(Self::ClaudeCode),
            "codex" => Some(Self::Codex),
            "grok" => Some(Self::Grok),
            "chatgpt" => Some(Self::ChatGpt),
            "claude-ai" => Some(Self::ClaudeAi),
            "grok-chat" => Some(Self::GrokChat),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
/// One session, as the list shows it.
pub struct SessionSummary {
    /// Which agent recorded it.
    pub source: Source,
    /// The agent's own session id.
    pub id: String,
    /// The agent's title, else the first prompt.
    pub title: String,
    /// The folder's last path segment, for the row.
    pub project: String,
    /// The folder the session runs in.
    pub cwd: String,
    /// Where it was started: `terminal`, `claude-app`, `codex-app`, `program`.
    pub started_in: String,
    /// When the transcript last changed, ms since the epoch.
    pub last_activity_ms: u64,
    /// Written within [`WORKING_WINDOW`].
    pub working: bool,
    /// Still open in a terminal: a Claude Code or Codex process runs in its
    /// folder and this is that folder's newest session (see [`alive`]).
    pub alive: bool,
    /// The transcript file. Never sent to the app.
    #[serde(skip)]
    pub path: PathBuf,
}

/// One entry of a transcript mirror.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
#[expect(missing_docs, reason = "fields are self-describing wire fields")]
pub enum Item {
    /// What the person typed.
    User { text: String, at: Option<String> },
    /// What the agent said.
    Assistant { text: String, at: Option<String> },
    /// A tool the agent ran.
    ToolCall {
        id: String,
        name: String,
        summary: String,
        /// Files the call reads or changes.
        files: Vec<String>,
        at: Option<String>,
    },
    /// What a tool answered.
    ToolResult {
        id: String,
        text: String,
        is_error: bool,
    },
}

/// One slice of a transcript, from `offset` up to the last whole line.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    /// The items in the slice.
    pub items: Vec<Item>,
    /// Where the next read starts.
    pub next_offset: u64,
    /// The transcript shrank below the asked offset (it was replaced), so
    /// this page starts again from the top: the reader drops what it has.
    pub reset: bool,
}

/// Why a transcript could not be read.
#[derive(Debug, thiserror::Error)]
pub enum ReadError {
    /// The session's file is gone.
    #[error("no such session")]
    NotFound,
    /// The file could not be read.
    #[error("could not read the session: {0}")]
    Io(#[from] std::io::Error),
}

/// Every session under `home`, newest first.
pub fn discover(home: &Path, now: SystemTime) -> Vec<SessionSummary> {
    let mut sessions = Vec::new();
    for path in claude_files(home) {
        if let Some(summary) = summarize(Source::ClaudeCode, &path, now) {
            sessions.push(summary);
        }
    }
    let names = codex_names(home);
    for path in codex_files(home) {
        if let Some(mut summary) = summarize(Source::Codex, &path, now) {
            if let Some(name) = names.get(&summary.id) {
                summary.title = clip(name, TITLE_LIMIT);
            }
            sessions.push(summary);
        }
    }
    sessions.extend(grok::sessions(home, now));
    sessions.extend(imports::sessions(home, now));
    let listed: HashSet<&Path> = sessions.iter().map(|s| s.path.as_path()).collect();
    if let Ok(mut cache) = SUMMARIES.lock() {
        cache.retain(|path, _| listed.contains(path.as_path()));
    }
    sessions.sort_by(|a, b| b.last_activity_ms.cmp(&a.last_activity_ms));
    alive::mark(&mut sessions, &alive::agent_folders());
    sessions
}

/// A file's length and modified time when its summary was read.
type Cached = (u64, SystemTime, SessionSummary);

/// Summaries already read, by file, with the length and modified time they
/// were read at: polling re-reads only files that changed.
static SUMMARIES: LazyLock<Mutex<HashMap<PathBuf, Cached>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Finds a listed session by source and id. Ids never become paths: the id
/// is looked up among the files discovery found.
pub fn find(home: &Path, source: Source, id: &str, now: SystemTime) -> Option<SessionSummary> {
    if !is_session_id(id) {
        return None;
    }
    let files = match source {
        Source::ClaudeCode => claude_files(home),
        Source::Codex => codex_files(home),
        Source::Grok => {
            return grok::sessions(home, now)
                .into_iter()
                .find(|session| session.id == id);
        }
        Source::ChatGpt | Source::ClaudeAi | Source::GrokChat => {
            return imports::sessions(home, now)
                .into_iter()
                .find(|session| session.source == source && session.id == id);
        }
    };
    files
        .into_iter()
        .filter(|path| file_id(source, path).as_deref() == Some(id))
        .find_map(|path| summarize(source, &path, now))
}

/// Reads the transcript from `offset`, up to its last complete line.
pub fn read_page(session: &SessionSummary, offset: u64) -> Result<Page, ReadError> {
    match session.source {
        Source::Grok => return grok::read_page(session, offset),
        Source::ChatGpt | Source::ClaudeAi | Source::GrokChat => {
            return imports::read_page(session, offset);
        }
        Source::ClaudeCode | Source::Codex => {}
    }
    let mut file = File::open(&session.path).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => ReadError::NotFound,
        _ => ReadError::Io(error),
    })?;
    let len = file.metadata()?.len();
    let mut start = if offset > len { 0 } else { offset };
    // A first read of a long transcript starts near its end, on a line.
    if start == 0 && len > FIRST_READ_BYTES {
        start = line_start_after(&mut file, len - FIRST_READ_BYTES)?;
    }
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::new();
    file.take(len - start).read_to_end(&mut bytes)?;
    let complete = bytes.iter().rposition(|b| *b == b'\n').map_or(0, |i| i + 1);
    let text = String::from_utf8_lossy(&bytes[..complete]);
    let items = match session.source {
        Source::ClaudeCode => claude_items(&text),
        Source::Codex => codex_items(&text),
        Source::Grok | Source::ChatGpt | Source::ClaudeAi | Source::GrokChat => Vec::new(),
    };
    Ok(Page {
        items,
        next_offset: start + complete as u64,
        reset: offset > len,
    })
}

/// The offset just past the first newline at or after `from`.
fn line_start_after(file: &mut File, from: u64) -> std::io::Result<u64> {
    file.seek(SeekFrom::Start(from))?;
    let mut bytes = Vec::new();
    file.take(TEXT_SCAN_BYTES).read_to_end(&mut bytes)?;
    Ok(bytes
        .iter()
        .position(|b| *b == b'\n')
        .map_or(from, |i| from + i as u64 + 1))
}

/// Files the transcript's tool calls read or changed, first use first.
pub fn files_touched(items: &[Item]) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for item in items {
        if let Item::ToolCall { files: used, .. } = item {
            for file in used {
                if !files.contains(file) {
                    files.push(file.clone());
                }
            }
        }
    }
    files
}

/// Codex's own thread names (`~/.codex/session_index.jsonl`), latest wins.
fn codex_names(home: &Path) -> std::collections::HashMap<String, String> {
    let mut names = std::collections::HashMap::new();
    let Ok(text) = std::fs::read_to_string(home.join(".codex/session_index.jsonl")) else {
        return names;
    };
    for record in records(&text) {
        if let (Some(id), Some(name)) = (
            record.get("id").and_then(Value::as_str),
            record.get("thread_name").and_then(Value::as_str),
        ) && !name.trim().is_empty()
        {
            names.insert(id.to_owned(), name.to_owned());
        }
    }
    names
}

pub(crate) fn is_session_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn claude_files(home: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let Ok(projects) = std::fs::read_dir(home.join(".claude/projects")) else {
        return files;
    };
    for project in projects.flatten() {
        let Ok(entries) = std::fs::read_dir(project.path()) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().is_some_and(|e| e == "jsonl") && path.is_file() {
                files.push(path);
            }
        }
    }
    files
}

fn codex_files(home: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    // Archived threads keep their rollouts in a flat folder of their own.
    let mut dirs = vec![
        home.join(".codex/sessions"),
        home.join(".codex/archived_sessions"),
    ];
    while let Some(dir) = dirs.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                dirs.push(path);
            } else if kind.is_file()
                && path.extension().is_some_and(|e| e == "jsonl")
                && path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("rollout-"))
            {
                files.push(path);
            }
        }
    }
    files
}

/// Claude: the file stem is the session id. Codex: the rollout name ends
/// with the thread id (`rollout-<date>T<time>-<uuid>.jsonl`).
fn file_id(source: Source, path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_str()?;
    match source {
        Source::ClaudeCode => Some(stem.to_owned()),
        Source::Grok | Source::ChatGpt | Source::ClaudeAi | Source::GrokChat => None,
        Source::Codex => {
            // A uuid is the last five dash-separated groups.
            let parts: Vec<&str> = stem.rsplitn(6, '-').collect();
            if parts.len() < 6 {
                return None;
            }
            let mut uuid: Vec<&str> = parts[..5].to_vec();
            uuid.reverse();
            Some(uuid.join("-"))
        }
    }
}

fn summarize(source: Source, path: &Path, now: SystemTime) -> Option<SessionSummary> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let working = now
        .duration_since(modified)
        .map(|age| age <= WORKING_WINDOW)
        .unwrap_or(true);
    if let Ok(cache) = SUMMARIES.lock()
        && let Some((len, at, summary)) = cache.get(path)
        && *len == meta.len()
        && *at == modified
    {
        return Some(SessionSummary {
            working,
            ..summary.clone()
        });
    }
    let summary = read_summary(source, path, &meta, modified, working)?;
    if let Ok(mut cache) = SUMMARIES.lock() {
        cache.insert(path.to_owned(), (meta.len(), modified, summary.clone()));
    }
    Some(summary)
}

fn read_summary(
    source: Source,
    path: &Path,
    meta: &std::fs::Metadata,
    modified: SystemTime,
    working: bool,
) -> Option<SessionSummary> {
    let id = file_id(source, path)?;
    let (head, tail) = head_and_tail(path, meta.len()).ok()?;
    let info = match source {
        Source::ClaudeCode => claude_info(&head, &tail),
        Source::Codex => codex_info(&head, &tail),
        Source::Grok | Source::ChatGpt | Source::ClaudeAi | Source::GrokChat => None,
    }?;
    let project = Path::new(&info.cwd)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&info.cwd)
        .to_owned();
    Some(SessionSummary {
        source,
        title: info
            .title
            .map(|t| clip(&t, TITLE_LIMIT))
            .unwrap_or_else(|| format!("{project} session")),
        project,
        cwd: info.cwd,
        started_in: info.started_in,
        last_activity_ms: modified
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
        working,
        alive: false,
        id,
        path: path.to_owned(),
    })
}

fn head_and_tail(path: &Path, len: u64) -> std::io::Result<(String, String)> {
    let mut file = File::open(path)?;
    let mut head = Vec::new();
    (&mut file).take(HEAD_BYTES).read_to_end(&mut head)?;
    let tail_start = len.saturating_sub(TAIL_BYTES);
    file.seek(SeekFrom::Start(tail_start))?;
    let mut tail = Vec::new();
    file.read_to_end(&mut tail)?;
    Ok((
        String::from_utf8_lossy(&head).into_owned(),
        String::from_utf8_lossy(&tail).into_owned(),
    ))
}

struct Info {
    cwd: String,
    title: Option<String>,
    started_in: String,
}

fn records(text: &str) -> impl DoubleEndedIterator<Item = Value> + '_ {
    text.lines()
        .filter_map(|line| serde_json::from_str(line).ok())
}

fn claude_info(head: &str, tail: &str) -> Option<Info> {
    let mut cwd = None;
    let mut entrypoint = None;
    let mut first_prompt = None;
    for record in records(head) {
        if cwd.is_none() {
            cwd = record.get("cwd").and_then(Value::as_str).map(str::to_owned);
        }
        if entrypoint.is_none() {
            entrypoint = record
                .get("entrypoint")
                .and_then(Value::as_str)
                .map(str::to_owned);
        }
        if first_prompt.is_none() && is_claude_prompt(&record) {
            first_prompt = claude_user_text(&record);
        }
    }
    let ai_title =
        records(tail)
            .rev()
            .find_map(|record| match record.get("type").and_then(Value::as_str) {
                Some("ai-title") => record
                    .get("aiTitle")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                Some("summary") => record
                    .get("summary")
                    .and_then(Value::as_str)
                    .map(str::to_owned),
                _ => None,
            });
    let cwd = cwd.or_else(|| {
        records(tail).find_map(|r| r.get("cwd").and_then(Value::as_str).map(str::to_owned))
    })?;
    Some(Info {
        cwd,
        title: ai_title.or(first_prompt).filter(|t| !t.trim().is_empty()),
        started_in: match entrypoint.as_deref() {
            Some("cli") => "terminal",
            Some("claude-desktop") => "claude-app",
            _ => "program",
        }
        .to_owned(),
    })
}

fn codex_info(head: &str, tail: &str) -> Option<Info> {
    let mut cwd = None;
    let mut originator = None;
    let mut subagent = false;
    let mut first_prompt = None;
    for record in records(head) {
        let payload = record.get("payload");
        match record.get("type").and_then(Value::as_str) {
            Some("session_meta") if cwd.is_none() => {
                cwd = payload
                    .and_then(|p| p.get("cwd"))
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                originator = payload
                    .and_then(|p| p.get("originator"))
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                // A thread another thread spawned names its parent there.
                subagent = payload
                    .and_then(|p| p.get("source"))
                    .is_some_and(Value::is_object);
            }
            Some("response_item") if first_prompt.is_none() => {
                if let Some(p) = payload
                    && p.get("type").and_then(Value::as_str) == Some("message")
                    && p.get("role").and_then(Value::as_str) == Some("user")
                {
                    first_prompt = codex_text(p).filter(|t| is_codex_prompt(t));
                }
            }
            _ => {}
        }
    }
    let _ = tail;
    if subagent {
        return None;
    }
    Some(Info {
        cwd: cwd?,
        title: first_prompt.map(|t| first_line(&t)),
        started_in: match originator.as_deref() {
            Some(o) if o.contains("cli") || o.contains("tui") => "terminal",
            Some("Codex Desktop") | Some("codex_work_desktop") => "codex-app",
            _ => "program",
        }
        .to_owned(),
    })
}

/// Codex records its injected context (`<environment_context>`, the
/// AGENTS.md text) as user messages; those are not what the person typed.
fn is_codex_prompt(text: &str) -> bool {
    let text = text.trim_start();
    !text.starts_with('<') && !text.starts_with("# AGENTS.md")
}

fn is_claude_prompt(record: &Value) -> bool {
    record.get("type").and_then(Value::as_str) == Some("user")
        && record.get("isSidechain").and_then(Value::as_bool) != Some(true)
        && record.get("isMeta").and_then(Value::as_bool) != Some(true)
        && claude_user_text(record).is_some_and(|t| !t.starts_with('<'))
}

fn claude_user_text(record: &Value) -> Option<String> {
    let content = record.get("message")?.get("content")?;
    if let Some(text) = content.as_str() {
        return Some(text.to_owned());
    }
    let texts: Vec<&str> = content
        .as_array()?
        .iter()
        .filter(|p| p.get("type").and_then(Value::as_str) == Some("text"))
        .filter_map(|p| p.get("text").and_then(Value::as_str))
        .collect();
    (!texts.is_empty()).then(|| texts.join("\n"))
}

/// The mirror of a Claude Code transcript slice.
pub fn claude_items(text: &str) -> Vec<Item> {
    let mut items = Vec::new();
    for record in records(text) {
        if record.get("isSidechain").and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let at = record
            .get("timestamp")
            .and_then(Value::as_str)
            .map(str::to_owned);
        match record.get("type").and_then(Value::as_str) {
            Some("user") => {
                if record.get("isMeta").and_then(Value::as_bool) == Some(true) {
                    continue;
                }
                let Some(content) = record.get("message").and_then(|m| m.get("content")) else {
                    continue;
                };
                if let Some(parts) = content.as_array() {
                    for part in parts {
                        if part.get("type").and_then(Value::as_str) == Some("tool_result") {
                            items.push(Item::ToolResult {
                                id: str_field(part, "tool_use_id"),
                                text: clip(&result_text(part.get("content")), TEXT_LIMIT),
                                is_error: part.get("is_error").and_then(Value::as_bool)
                                    == Some(true),
                            });
                        }
                    }
                }
                if is_claude_prompt(&record)
                    && let Some(text) = claude_user_text(&record)
                {
                    items.push(Item::User {
                        text: clip(&text, TEXT_LIMIT),
                        at,
                    });
                }
            }
            Some("assistant") => {
                let Some(parts) = record
                    .get("message")
                    .and_then(|m| m.get("content"))
                    .and_then(Value::as_array)
                else {
                    continue;
                };
                for part in parts {
                    match part.get("type").and_then(Value::as_str) {
                        Some("text") => {
                            let text = str_field(part, "text");
                            if !text.trim().is_empty() {
                                items.push(Item::Assistant {
                                    text: clip(&text, TEXT_LIMIT),
                                    at: at.clone(),
                                });
                            }
                        }
                        Some("tool_use") => {
                            let input = part.get("input").cloned().unwrap_or(Value::Null);
                            let name = str_field(part, "name");
                            items.push(Item::ToolCall {
                                id: str_field(part, "id"),
                                summary: tool_summary(&name, &input),
                                files: tool_files(&input),
                                name,
                                at: at.clone(),
                            });
                        }
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    items
}

/// The mirror of a Codex rollout slice.
pub fn codex_items(text: &str) -> Vec<Item> {
    let mut items = Vec::new();
    for record in records(text) {
        if record.get("type").and_then(Value::as_str) != Some("response_item") {
            continue;
        }
        let at = record
            .get("timestamp")
            .and_then(Value::as_str)
            .map(str::to_owned);
        let Some(p) = record.get("payload") else {
            continue;
        };
        match p.get("type").and_then(Value::as_str) {
            Some("message") => {
                let Some(text) = codex_text(p) else { continue };
                match p.get("role").and_then(Value::as_str) {
                    Some("user") if is_codex_prompt(&text) => items.push(Item::User {
                        text: clip(&text, TEXT_LIMIT),
                        at,
                    }),
                    Some("assistant") => items.push(Item::Assistant {
                        text: clip(&text, TEXT_LIMIT),
                        at,
                    }),
                    _ => {}
                }
            }
            Some("function_call") | Some("custom_tool_call") => {
                let name = str_field(p, "name");
                let raw = p
                    .get("arguments")
                    .or_else(|| p.get("input"))
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let input =
                    serde_json::from_str(raw).unwrap_or_else(|_| Value::String(raw.to_owned()));
                items.push(Item::ToolCall {
                    id: str_field(p, "call_id"),
                    summary: tool_summary(&name, &input),
                    files: tool_files(&input),
                    name,
                    at,
                });
            }
            Some("function_call_output") | Some("custom_tool_call_output") => {
                items.push(Item::ToolResult {
                    id: str_field(p, "call_id"),
                    text: clip(&result_text(p.get("output")), TEXT_LIMIT),
                    is_error: false,
                });
            }
            _ => {}
        }
    }
    items
}

fn codex_text(payload: &Value) -> Option<String> {
    let texts: Vec<&str> = payload
        .get("content")?
        .as_array()?
        .iter()
        .filter_map(|p| p.get("text").and_then(Value::as_str))
        .collect();
    (!texts.is_empty()).then(|| texts.join("\n"))
}

fn result_text(content: Option<&Value>) -> String {
    match content {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        Some(Value::Object(object)) => object
            .get("output")
            .and_then(Value::as_str)
            .map(str::to_owned)
            .unwrap_or_default(),
        _ => String::new(),
    }
}

const FILE_KEYS: [&str; 4] = ["file_path", "notebook_path", "path", "filePath"];

fn tool_files(input: &Value) -> Vec<String> {
    FILE_KEYS
        .iter()
        .filter_map(|key| input.get(*key).and_then(Value::as_str))
        .filter(|p| p.starts_with('/') || p.starts_with('~'))
        .map(str::to_owned)
        .collect()
}

fn tool_summary(name: &str, input: &Value) -> String {
    let pick = [
        "command",
        "cmd",
        "file_path",
        "path",
        "pattern",
        "query",
        "url",
        "description",
        "prompt",
    ]
    .iter()
    .find_map(|key| match input.get(*key) {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Array(parts)) => Some(
            parts
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(" "),
        ),
        _ => None,
    })
    .or_else(|| input.as_str().map(str::to_owned));
    match pick {
        Some(text) => format!("{name}: {}", clip(&first_line(&text), 200)),
        None => name.to_owned(),
    }
}

fn str_field(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

fn first_line(text: &str) -> String {
    text.lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or_default()
        .to_owned()
}

/// Trims, masks secrets (a transcript quotes tool output, which can hold
/// tokens) and shortens to `limit` characters.
pub(crate) fn clip(text: &str, limit: usize) -> String {
    let masked = secret_masking::Masker::default()
        .mask(text.trim())
        .text
        .into_owned();
    let text = masked.as_str();
    if text.chars().count() <= limit {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(limit).collect();
    out.push('…');
    out
}

#[cfg(test)]
mod test;
