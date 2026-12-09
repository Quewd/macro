/**
 * Eric's owned sound library, read by reference from the local sound server
 * (`~/code/bin/quewd-sounds-server`, 127.0.0.1 only). Nothing is copied: the
 * server lists the catalog and streams the original file. Read-only.
 */
const DEFAULT_BASE = 'http://127.0.0.1:8761';

export function soundsBase(): string {
  const fromWindow =
    typeof window !== 'undefined'
      ? (window as { __QUEWD_SOUNDS_URL__?: string }).__QUEWD_SOUNDS_URL__
      : undefined;
  return fromWindow ?? DEFAULT_BASE;
}

export type Sound = {
  id: number;
  name: string;
  library: string;
  folder: string;
  role: string | null;
  sizeBytes: number | null;
  available: boolean;
};

export type SoundPack = {
  name: string;
  tier: string | null;
  count: number;
  folders: { name: string; count: number }[];
};

export type SoundQuery = {
  q: string;
  library?: string;
  folder?: string;
  limit?: number;
  offset?: number;
};

export function soundsUrl(query: SoundQuery, base = soundsBase()): string {
  const p = new URLSearchParams();
  if (query.q.trim()) p.set('q', query.q.trim());
  if (query.library) p.set('library', query.library);
  if (query.folder) p.set('folder', query.folder);
  p.set('limit', String(query.limit ?? 100));
  if (query.offset) p.set('offset', String(query.offset));
  return `${base}/sounds?${p.toString()}`;
}

export function soundFileUrl(id: number, base = soundsBase()): string {
  return `${base}/file/${id}`;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`sounds ${res.status}`);
  return (await res.json()) as T;
}

export const listSounds = (query: SoundQuery) =>
  getJson<{ total: number; offset: number; items: Sound[] }>(soundsUrl(query));

export const listPacks = () =>
  getJson<{ packs: SoundPack[] }>(`${soundsBase()}/packs`);

export function formatSize(bytes: number | null): string {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
