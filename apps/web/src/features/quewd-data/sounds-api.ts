import { SERVER_HOSTS } from '@core/constant/servers';
import { fetchWithToken } from '@core/util/fetchWithToken';

/**
 * The owner's purchased SFX library, served by Quewd from its own R2 by
 * reference: owner-only, with short-lived signed URLs fetched on play or
 * download. Read-only — nothing is copied, and nothing touches legacy quewd.com.
 */
const host: string = SERVER_HOSTS['cognition-service'];

export type Sound = {
  id: string;
  name: string;
  pack: string;
  folder: string;
  sizeBytes: number | null;
  available: boolean;
};

export type SoundPack = {
  name: string;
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

/** preview to play, original to download, waveform for its peaks JSON. */
export type SoundRole = 'preview' | 'original' | 'waveform';

function soundsPath(query: SoundQuery): string {
  const p = new URLSearchParams();
  if (query.q.trim()) p.set('q', query.q.trim());
  if (query.library) p.set('library', query.library);
  if (query.folder) p.set('folder', query.folder);
  p.set('limit', String(query.limit ?? 100));
  if (query.offset) p.set('offset', String(query.offset));
  return `${host}/quewd/sounds?${p.toString()}`;
}

/** One page of the owned library. Read-only. */
export function listSounds(query: SoundQuery) {
  return fetchWithToken<{ total: number; offset: number; items: Sound[] }>(
    soundsPath(query),
    { method: 'GET' }
  );
}

/** Packs and their folders, with counts. */
export function listPacks() {
  return fetchWithToken<{ packs: SoundPack[] }>(`${host}/quewd/sounds/packs`, {
    method: 'GET',
  });
}

/** A fresh signed URL for one sound, fetched when it is played or downloaded. */
export function soundFileUrl(id: string, role: SoundRole = 'preview') {
  return fetchWithToken<{ url: string }>(
    `${host}/quewd/sounds/${encodeURIComponent(id)}/file?role=${role}`,
    { method: 'GET' }
  );
}

export function formatSize(bytes: number | null): string {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
