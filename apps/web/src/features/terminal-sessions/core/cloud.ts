import type { StartedIn, TerminalSession, TerminalSource } from './bridge';

/** A session as the cloud keeps it: the listing only, never a transcript. */
export type CloudSession = {
  computer: string;
  source: TerminalSource;
  id: string;
  title: string;
  project: string;
  cwd: string;
  startedIn: StartedIn;
  lastActivityAt: string;
};

export type ListSource = 'mac' | 'cloud' | 'saved';

const CACHE_KEY = 'quewd.terminalSessions.saved';
const COMPUTER_KEY = 'quewd.terminalSessions.computer';
/** An unchanged list is sent again this often, so the cloud copy stays fresh. */
const RESEND_MS = 5 * 60_000;
/** A changed list waits this long after the last send (the Mac's list changes every few seconds while an agent works). */
const MIN_GAP_MS = 30_000;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function toCloud(
  sessions: TerminalSession[]
): Omit<CloudSession, 'computer'>[] {
  return sessions.map((s) => ({
    source: s.source,
    id: s.id,
    title: s.title,
    project: s.project,
    cwd: s.cwd,
    startedIn: s.startedIn,
    lastActivityAt: new Date(s.lastActivityMs).toISOString(),
  }));
}

export function fromCloud(rows: CloudSession[]): TerminalSession[] {
  return rows.map(({ lastActivityAt, ...row }) => ({
    ...row,
    lastActivityMs: Date.parse(lastActivityAt),
    working: false,
    alive: false,
  }));
}

/** This Mac's live list first, then the cloud copy, then the copy saved here. */
export function pickSessions(
  mac: TerminalSession[] | undefined,
  cloud: TerminalSession[] | undefined,
  saved: TerminalSession[]
): { sessions: TerminalSession[]; from: ListSource } | undefined {
  if (mac) return { sessions: mac, from: 'mac' };
  if (cloud) return { sessions: cloud, from: 'cloud' };
  if (saved.length > 0) return { sessions: saved, from: 'saved' };
  return undefined;
}

export function readCache(store: Store): TerminalSession[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(CACHE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as TerminalSession[]) : [];
  } catch {
    return [];
  }
}

export function writeCache(store: Store, sessions: TerminalSession[]) {
  try {
    store.setItem(CACHE_KEY, JSON.stringify(sessions));
  } catch {
    // A full or blocked store only loses the offline copy.
  }
}

/** Whether to send the list: when it changed (at most every 30 s), or when the last send is old. */
export function pushDue(
  last: { sent: string | undefined; at: number },
  next: string,
  now: number
): boolean {
  const since = now - last.at;
  if (last.sent === undefined) return true;
  return since >= RESEND_MS || (last.sent !== next && since >= MIN_GAP_MS);
}

/** A stable name for this computer in the cloud list, kept across restarts. */
export function computerName(store: Store): string {
  const known = store.getItem(COMPUTER_KEY);
  if (known) return known;
  const name = `Mac ${crypto.randomUUID().slice(0, 4)}`;
  try {
    store.setItem(COMPUTER_KEY, name);
  } catch {
    // Without a store the name changes each launch; the old copy ages out.
  }
  return name;
}
