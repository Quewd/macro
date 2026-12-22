import type { DecisionStatus } from '@app/features/quewd-data/review/model';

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

/** The newest request for changes a guest made on the link. */
export interface RevisionRequest {
  name: string;
  note: string;
  /** Seconds since 1970. */
  at: number;
}

export interface ShareGuest {
  approved: boolean;
  approvedBy: string | null;
  /** What the client said when approving, if anything. */
  approvalNote?: string | null;
  revisions?: RevisionRequest | null;
  revisionRounds?: number;
}

/** Where a client link stands: approved is final; revisions can repeat. */
export type GuestStatus = DecisionStatus;

export function guestStatus(guest: ShareGuest): GuestStatus {
  if (guest.approved)
    return {
      kind: 'approved',
      by: guest.approvedBy ?? '',
      note: guest.approvalNote ?? null,
    };
  if (guest.revisions)
    return {
      kind: 'revisions',
      by: guest.revisions.name,
      note: guest.revisions.note,
      round: Math.max(1, guest.revisionRounds ?? 1),
    };
  return { kind: 'open' };
}

/** Once approved, neither decision is offered again (the server refuses too). */
export function decisionsOpen(status: GuestStatus): boolean {
  return status.kind !== 'approved';
}

/** A download the server allowed; `attachment` says the link saves itself. */
export interface ShareDownload {
  url: string;
  name: string;
  attachment: boolean;
}

/** What the person holding the link may do beyond watching and commenting. */
export interface ShareAccess {
  member: boolean;
  canDownload: boolean;
}

/** The status after a decision the server accepted. */
export function afterDecision(
  status: GuestStatus,
  decision:
    | { kind: 'approved'; name: string; note: string }
    | { kind: 'revisions'; name: string; note: string }
): GuestStatus {
  if (status.kind === 'approved') return status;
  if (decision.kind === 'approved')
    return { kind: 'approved', by: decision.name, note: decision.note || null };
  return {
    kind: 'revisions',
    by: decision.name,
    note: decision.note,
    round: status.kind === 'revisions' ? status.round + 1 : 1,
  };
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
