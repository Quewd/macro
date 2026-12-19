
### Repositories in native Herdr sessions

Quewd can include `repoUrl` when opening a session on quewd-desktop. Native Herdr
sessions look for the matching origin in the configured workspace directory
(and its child directories), then in this daemon's repository cache. A missing
repository is cloned using the operator's Git credentials. New worktrees start
from a fresh fetch of `origin/main`; quewd-desktop never pulls into the operator's
working branch. A repository without `main` produces an error.

quewd-desktop adds the worktree with `git worktree add`. The session ID determines its path
and branch, so redelivery reuses existing work without resetting edits. Cached
repositories and worktrees live under `~/.quewd-desktop/herdr/<harness-id>/`. Each
paired quewd-desktop instance has one configuration and its own storage directory.

### Reconnecting native sessions

quewd-desktop records native session IDs and transcript locations in private files in
its instance directory. ACP `session/load` replays the native transcript before
acknowledging the load. A running Herdr agent is reattached; an explicitly missing
agent resumes its native session on the next prompt. Socket errors do not create
replacement agents. Changing the configured provider does not convert existing
sessions into sessions for the other provider.

After quewd-desktop restarts or its runtime connection reconnects, the harness service
initializes the new connection and calls ACP `session/list`. herdr-acp lists
the sessions whose Herdr agent still runs, each with `updatedAt` set to its
transcript's last write. The service loads the ones with recent activity (in
Herdr or in Quewd), an unfinished turn, or queued prompts; that replays local
history Quewd missed and resumes forwarding without a Quewd prompt. A session
idle for longer loads on its next Quewd prompt, so local work started in it
after the reconnect reaches Quewd only from then. Agents closed in Herdr are not
reopened.

Closing a session's agent in Herdr (its tab or pane, by you or the agent) is
reported to Quewd once with the ACP extension notification `_session/closed`.
Only Herdr's explicit `agent_not_found` answer counts, checked every few
seconds while no Quewd prompt runs; socket errors, timeouts, and unreadable
answers are never reported, and neither is quewd-desktop or its connection stopping.
Only an agent this quewd-desktop run launched or saw running counts, so sessions
restored after Herdr itself restarted, whose agents are all gone, stay visible.
Quewd archives the session if its owner turned on archiving when the runtime
closes and the session is idle. The next prompt still relaunches the agent,
and a close of that new agent is reported again.

A background reader forwards local TUI turns even without a Quewd prompt.
Complete JSONL records are read in bounded batches. Partial lines wait for the
next append; truncation or replacement requires a reload. Turn boundaries are
forwarded in order, including multiple local turns between polls.
Only typed prompts start a local turn; Claude Code's own transcript lines
(reminders, compaction summaries, local slash command output) do not, and an
Esc interrupt ends the turn as cancelled. A local turn whose transcript never
records an end, such as one cut short by a closed CLI, ends once Herdr reports
the agent idle and the transcript has been quiet for a few seconds.

### Native controls and MCP

Model selection from Quewd applies before launch and to idle native sessions.
Claude receives `/model <id>`; Codex opens its native model picker, selects the
exact model row, and retains the reasoning level selected by the native picker.
Each key requires the expected dialog, session identity, and unchanged screen
and state generation. Only native confirmation reports success; unexpected
screens require completing the selection in Herdr. The session is not restarted.

The model label follows native transcript metadata, including after a reload.
Codex also reports its live footer model before a turn and reads available models
from its installed CLI catalog. Until the native agent identifies its model, an
unconfigured session reports the native default. Claude identifies the actual
model when its first assistant record arrives.

Unconfirmed prompt submission is reported as an error, never retried by pressing
Enter. Cancellation (Stop in Quewd, for a Quewd prompt or an observed native
turn) presses Escape until Herdr reports the agent stopped or the transcript
records the turn's end, at most three times (Claude Code's vim editor mode
spends the first Escape leaving insert mode), and never sends an input-clearing
key. A turn the transcript already ended gets no press, since Escape at an idle
Claude Code prompt opens its rewind menu. The turn reports `cancelled` only once
the agent has stopped; if it keeps running, quewd-desktop follows it to its real end.

A prompt from Quewd while a native turn is running or a dialog is showing
waits, like input typed into the TUI mid-turn. The running turn keeps streaming
and its permission dialogs still reach Quewd; the prompt is typed once the turn
ends. A turn is running while Herdr reports the agent working and the transcript
has not recorded the turn's end: Claude Code keeps reporting working after its
turn while a background command (a dev server, a CI watch) runs, and a prompt
then is typed at once. The status message is never read. Stopping from Quewd
while it waits interrupts the native turn and drops the prompt, which fails with
a `prompt_not_delivered` notice so Quewd shows the message was never typed in
rather than a stopped turn. Claude Code's exit confirmation, left by a second
Ctrl-C while background work runs, is dismissed with Escape ("Stay") before the
prompt is typed.

New and reloaded sessions advertise `/compact`, `/init`, and `/fast` in Quewd;
Codex also advertises `/ultrafast`. Speed controls are delivered unchanged to
the native TUI. Quewd acknowledges delivery without claiming the setting
changed: check the response in Herdr, including any confirmation or unavailable
mode message. Claude accepts `/fast on` and `/fast off`; bare `/fast` opens its
native controls. Codex's speed commands toggle tiers available to its current
model and account. Claude also advertises `/effort`, with an optional level,
`auto`, or `status`. Codex advertises `/model`, which opens its native model and
reasoning effort picker; choose the level in Herdr. These native controls need not
generate an assistant turn, so they do not wait for transcript output. Ordinary
prompts still require confirmation.

For Codex, `/effort` or `/effort status` reports the active model, effort, and
available levels directly in Quewd. `/effort high` (or another supported level)
selects that level in the current model's native picker and waits for the footer
to confirm it. `/effort default` restores the model's catalog default. Explicit
`max` and `ultra` requests can navigate the advanced reasoning picker. Additional
warnings or unrecognized dialogs require native interaction; they are not
accepted automatically. These commands keep the current model and session.

Effort choices are validated by the native agent. Quewd's model dropdown only
projects the ACP model option; it does not currently expose a separate effort
selector or mirror effort changes made inside Herdr.

Herdr does not provide command discovery; this is a curated built-in list, not
the full set of native commands or installed skills. Session-switching commands
such as `/resume`, `/new`, and `/fork` are not advertised because Quewd tracks a
specific native session. Automatic recovery still resumes that saved session.

Remote permission answers require a recognized approval shortcut, the same
visible dialog, and the same Herdr state generation. Sign-in prompts and other
unknown dialogs require native interaction. Herdr does not offer an atomic
compare-and-send-key operation, so native interaction remains the authority.

Quewd offers **Always allow** next to **Allow once**. When the dialog shows its
own "Yes, and don't ask again ..." answer with a known shortcut, Always allow
presses it and the native agent keeps the rule. Otherwise quewd-desktop approves the
dialog and remembers the tool for the rest of the session: Claude Code's tool
name (such as `Bash`) or Codex's exact command. Later dialogs for it are
approved without asking Quewd. These standing approvals live in quewd-desktop's memory
and end when quewd-desktop restarts.

Quewd supplies the session's configured MCP connections when quewd-desktop binds it:
owner-connection sessions include enabled connected apps and custom MCP servers;
explicit agent selections retain their selected apps. All connections use the
session credential through Quewd's egress proxy.

Claude receives MCP configuration in a private file. Codex receives per-launch
MCP overrides; HTTP credentials come from private environment files sourced in
the native pane, and stdio servers use private launch scripts. This requires a
Bourne-compatible pane shell. User-wide Codex configuration is unchanged. SSE MCP
servers are rejected for Codex; use streamable HTTP.

A native agent reads its Quewd credential once, at launch, and keeps it while
it runs. When a session binds again (quewd-desktop restarted, updated itself or
reconnected, or Quewd reloaded the session), Quewd asks quewd-desktop for the
credential the session's running agent was launched with (ACP
`_session/credential`, advertised in `initialize`) and keeps it when it is
still the session's, so the agent's Quewd tools keep working without a
relaunch. quewd-desktop records each launch's MCP servers in a private file to answer
this; for agents an older quewd-desktop launched it reads Claude's MCP config. When
Quewd hands over a different credential anyway, quewd-desktop reports the agent stale
(`_session/credential_stale`), which Quewd shows on the session and in quewd-desktop's
Sessions tab, and the next Quewd prompt relaunches the agent with the new
credential (`/exit` or `/quit`, then a resume of the same conversation) before
typing it, once Herdr reports the agent idle and a resumable native session ID
is known. An agent that is not idle (a background command still runs), reports
no idle status or session ID (Codex under herdr-core), or does not exit takes
the prompt as it is and stays stale until a later prompt or manual restart.
Any launch, including the one after an agent was closed, clears the mark.

Codex's documented [MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
and [configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)
describe `env_http_headers` and per-server configuration.

### Setup

Start quewd-desktop inside Herdr and choose **Claude Code in herdr** or **Codex in
herdr** in Quickstart. Select a workspace directory containing your existing
clones and pair with Quewd. Native CLI authentication and Git credentials are
reused. Each instance has one configuration. The TUI and `quewd-desktop service`
share `~/.quewd-desktop/quewd-desktop.toml` (`%USERPROFILE%\.quewd-desktop\quewd-desktop.toml` on Windows;
`--config` overrides it), and only one quewd-desktop can serve a config at a time.
Another machine on the same computer is a named profile, `quewd-desktop --profile
<name>` (`~/.quewd-desktop/profiles/<name>.toml`); `quewd-desktop profiles` lists them. The
machine's name, access, and permission bypass are set on the web at
Settings → Machines. `allow_permission_bypass = false` in an old local config
no longer vetoes bypass: the machine's managers decide it on the web.

The Config tab adds **Model** (empty uses the native default, and is only the
launch fallback: Quewd picks each agent's model), **Extra args**
(shell-style quoting), **Storage** (empty uses automatic instance storage), and
**Open sessions** (foreground or background). Switching agents clears the
previous agent's model and extra arguments. Storage and focus preferences remain.
Session metadata stays in the instance directory even with custom worktree storage.
Choose a repository in Quewd's composer; local sessions always start from `main`.

### Herdr versions

quewd-desktop drives both herdrs and picks by where it runs (`src/herdr/cli.rs`):

Every native session opens in its own herdr workspace (a space in the herdr
app), never as a tab in quewd-desktop's or the operator's own. Its worktree is a plain
`git worktree add` from a fresh `origin/main`, under either herdr. Sessions open
in the background unless **Open sessions** is set to foreground. A workspace and
tab are named after the first line of the prompt that opened the session, past
quewd-desktop's hidden `<quewd-desktop-runtime>` header and other leading Quewd tags.

- **herdr 0.9** (`HERDR_ENV=1`): the `herdr` CLI. `herdr workspace create`
  opens each session's workspace; herdr starts agents and reports their status
  and session IDs. quewd-desktop does not use `herdr worktree`, which groups a
  worktree under the operator's repository workspace.
- **herdr-core and the herdr app** (`HC_TERMINAL_ID`): the `hc` at `HC_BIN`,
  which herdr-core sets when it starts a terminal (a terminal already running
  before herdr-core was updated has none until it is restarted). quewd-desktop never
  looks `hc` up on `PATH`: a process `hc run` starts inherits the herdr-core
  server's `PATH`, not the shell's. Without `HC_BIN`, sessions open no herdr
  tabs and the daemon log says why, the herdr agents are not offered, and
  `quewd-desktop herdr-acp` exits with the same error. Each session is a core terminal labelled with a new
  `herdr.space` and `herdr.tab`, so the app shows it in a space of its own.
  quewd-desktop starts the shell and then types `exec <agent> …` into it, so the agent
  gets the operator's login environment. The launch send omits
  `HC_TERMINAL_ID` so hc types the command as plain shell input. Prompt sends
  retain the sender identity. herdr-core refuses to type into a
  terminal whose output has not settled in its first seconds ("still
  starting"); nothing was typed, so quewd-desktop retries such a send for up to 30
  seconds. Space and tab names and focus go through `herdr-app do`, and quewd-desktop
  skips them when the app is not running.

herdr-core does not guess status; it shows what a program reports through
OSC 7501. Claude Code reports it. Codex does not, so under herdr-core a Codex
session loses four things: busy detection before a prompt, remote permission
answers (approve in Herdr), cancelling a turn Quewd did not start, and
automatic relaunch when its Quewd credential goes stale (restart it in Herdr).
Transcripts still end its turns. Without a reported session ID, quewd-desktop finds
Codex's transcript by working directory and start time. Viewer windows
(`quewd-desktop herdr-pane`) report their own state through OSC 7501.

## What opened a session

Each `New` trigger event says what opened its session
(`NewAgentSessionEvent::origin`). `src/trigger.rs` keeps it on `TriggerWork`, and
`src/dispatch.rs` copies it onto the create request, where the service stores it
with the session. quewd-desktop reports only what the event said. The service treats it
as a description, so it never decides a session's visibility or notifications.

## Replies to chat-agent mentions

Trigger prompts use the source channel/document message UUID as the control
action ID, scoped to their session. Initial mentions, follow-ups, and retries
after an existing-thread conflict all retain that ID. The backend joins it to
the authorized reply destination, so a completed external chat turn replaces
its pending thread reply. The backend retains the result and reserved reply ID
to retry channel updates without rerunning the prompt. Direct session controls
continue using newly generated action IDs.

After 24 hours, replies without a persisted completion are checked at most hourly.
Direct completion handling remains immediate. If a completion callback is lost
for an older reply, recovery can take an hour plus the recovery backlog; the
durable answer is retained. Successful pending announcements are not posted again.

Deploy the backend migration/service and update quewd-desktop to enable this path.
Previously released daemons generate unrelated action IDs; this change does
not repair old pending replies produced by those versions.
