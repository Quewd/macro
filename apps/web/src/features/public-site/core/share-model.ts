/**
 * An old quewd.com review link (`/share/<token>`), as V2's agent harness
 * answers it (`GET /quewd/share/<token>`): the link's title and its files,
 * each with a short-lived signed address.
 */
export interface SharedFile {
  name: string;
  mime: string | null;
  url: string;
}

export interface ShareGuest {
  approved: boolean;
  approvedBy: string | null;
}

export interface ShareComment {
  id: string;
  atSeconds: number | null;
  body: string;
  createdAt: number;
  authorName: string | null;
}

export interface ShareResponse {
  title: string;
  scope: string;
  files: SharedFile[];
  /** Set on a link the owner sent for one video: guests may comment and approve. */
  guest?: ShareGuest | null;
}

export type SharedFileKind = 'video' | 'image' | 'audio' | 'document';

export interface SharedFileView extends SharedFile {
  kind: SharedFileKind;
}

export interface ShareView {
  title: string;
  /** What the page opens with: the first video, else the first image or sound. */
  main: SharedFileView | null;
  files: SharedFileView[];
  guest: ShareGuest | null;
}

const MEDIA_KINDS: readonly SharedFileKind[] = ['video', 'image', 'audio'];

function kindOf(mime: string | null): SharedFileKind {
  const head = (mime ?? '').split('/')[0];
  return MEDIA_KINDS.find((kind) => kind === head) ?? 'document';
}

export function shareView(share: ShareResponse): ShareView {
  const files = share.files.map((file) => ({
    ...file,
    kind: kindOf(file.mime),
  }));
  const main =
    MEDIA_KINDS.map((kind) => files.find((file) => file.kind === kind)).find(
      Boolean
    ) ?? null;
  return {
    title: share.title || files[0]?.name || '',
    main,
    files,
    guest: share.guest ?? null,
  };
}
