/**
 * Personal sections for the conversation sidebar. The user's sections and
 * where each conversation sits live in one document that follows them across
 * devices; everything here is a pure function on that document.
 *
 * A placement is made by the user or suggested by auto-organize. The user's
 * word is final: a suggestion is never made over a hand placement, and
 * undoing a suggestion is itself a hand placement (back in Recent).
 */
import { sortConversationTimestamp } from './conversation-list';
import type { AgentConversationEntity } from './recent-conversations';

export type SectionSort = 'updated' | 'created' | 'name';

export type ConversationSectionRecord = {
  id: string;
  name: string;
  sort: SectionSort;
  collapsed: boolean;
};

export type Placement = {
  /** The section holding the conversation; null keeps it in Recent. */
  section: string | null;
  by: 'user' | 'auto';
  /** An auto placement the user has not yet confirmed or undone. */
  suggested?: boolean;
};

export type SectionsDocument = {
  version: 1;
  /** In display order. */
  sections: ConversationSectionRecord[];
  /** By conversation identity, `type:id`. */
  placements: Record<string, Placement>;
  /** Short hash of the title auto-organize last read, by identity. */
  classified: Record<string, string>;
};

export const EMPTY_SECTIONS: SectionsDocument = {
  version: 1,
  sections: [],
  placements: {},
  classified: {},
};

/** The most the server stores; the document stays well under its size cap. */
export const MAX_SECTIONS = 50;
export const MAX_SECTION_NAME = 60;
const MAX_TRACKED = 3000;

const SORTS: readonly SectionSort[] = ['updated', 'created', 'name'];

export function conversationIdentity(item: { type: string; id: string }) {
  return `${item.type}:${item.id}`;
}

export function cleanSectionName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, MAX_SECTION_NAME);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read what the server stored; anything unreadable is an empty document. */
export function parseSectionsDocument(value: unknown): SectionsDocument {
  if (!isRecord(value) || value.version !== 1) return EMPTY_SECTIONS;
  const sections: ConversationSectionRecord[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(value.sections) ? value.sections : []) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || seen.has(raw.id))
      continue;
    const name = cleanSectionName(typeof raw.name === 'string' ? raw.name : '');
    if (!name) continue;
    seen.add(raw.id);
    sections.push({
      id: raw.id,
      name,
      sort: SORTS.find((sort) => sort === raw.sort) ?? 'updated',
      collapsed: raw.collapsed === true,
    });
  }
  const placements: Record<string, Placement> = {};
  if (isRecord(value.placements)) {
    for (const [identity, raw] of Object.entries(value.placements)) {
      if (!isRecord(raw)) continue;
      const section = typeof raw.section === 'string' ? raw.section : null;
      if (section !== null && !seen.has(section)) continue;
      const by = raw.by === 'user' ? 'user' : 'auto';
      placements[identity] = {
        section,
        by,
        ...(by === 'auto' && raw.suggested === true ? { suggested: true } : {}),
      };
    }
  }
  const classified: Record<string, string> = {};
  if (isRecord(value.classified)) {
    for (const [identity, hash] of Object.entries(value.classified)) {
      if (typeof hash === 'string') classified[identity] = hash;
    }
  }
  return { version: 1, sections, placements, classified };
}

function newId(): string {
  return crypto.randomUUID();
}

/** Add a section at the end. Returns the document and the new id. */
export function createSection(
  doc: SectionsDocument,
  name: string,
  id: string = newId()
): { doc: SectionsDocument; id: string | undefined } {
  const clean = cleanSectionName(name);
  if (!clean || doc.sections.length >= MAX_SECTIONS)
    return { doc, id: undefined };
  const existing = findSectionByName(doc, clean);
  if (existing) return { doc, id: existing.id };
  return {
    doc: {
      ...doc,
      sections: [
        ...doc.sections,
        { id, name: clean, sort: 'updated', collapsed: false },
      ],
    },
    id,
  };
}

export function findSectionByName(
  doc: SectionsDocument,
  name: string
): ConversationSectionRecord | undefined {
  const wanted = cleanSectionName(name).toLowerCase();
  return doc.sections.find((section) => section.name.toLowerCase() === wanted);
}

function patchSection(
  doc: SectionsDocument,
  id: string,
  patch: Partial<Omit<ConversationSectionRecord, 'id'>>
): SectionsDocument {
  if (!doc.sections.some((section) => section.id === id)) return doc;
  return {
    ...doc,
    sections: doc.sections.map((section) =>
      section.id === id ? { ...section, ...patch } : section
    ),
  };
}

export function renameSection(
  doc: SectionsDocument,
  id: string,
  name: string
): SectionsDocument {
  const clean = cleanSectionName(name);
  const clash = findSectionByName(doc, clean);
  if (!clean || (clash && clash.id !== id)) return doc;
  return patchSection(doc, id, { name: clean });
}

export const setSectionSort = (
  doc: SectionsDocument,
  id: string,
  sort: SectionSort
) => patchSection(doc, id, { sort });

export const setSectionCollapsed = (
  doc: SectionsDocument,
  id: string,
  collapsed: boolean
) => patchSection(doc, id, { collapsed });

/** Remove a section; its conversations go back to Recent. */
export function removeSection(
  doc: SectionsDocument,
  id: string
): SectionsDocument {
  const placements: Record<string, Placement> = {};
  for (const [identity, placement] of Object.entries(doc.placements)) {
    if (placement.section !== id) placements[identity] = placement;
  }
  return {
    ...doc,
    sections: doc.sections.filter((section) => section.id !== id),
    placements,
  };
}

/** The user places a conversation by hand; `null` returns it to Recent. */
export function placeConversation(
  doc: SectionsDocument,
  identity: string,
  section: string | null
): SectionsDocument {
  if (
    section !== null &&
    !doc.sections.some((candidate) => candidate.id === section)
  )
    return doc;
  return {
    ...doc,
    placements: { ...doc.placements, [identity]: { section, by: 'user' } },
  };
}

/** Keep an auto placement: it becomes the user's own. */
export function acceptSuggestion(
  doc: SectionsDocument,
  identity: string
): SectionsDocument {
  const placement = doc.placements[identity];
  if (!placement?.suggested) return doc;
  return {
    ...doc,
    placements: {
      ...doc.placements,
      [identity]: { section: placement.section, by: 'user' },
    },
  };
}

/** Undo an auto placement: back in Recent, and never moved again. */
export function undoSuggestion(
  doc: SectionsDocument,
  identity: string
): SectionsDocument {
  if (!doc.placements[identity]?.suggested) return doc;
  return placeConversation(doc, identity, null);
}

/** The section a conversation sits in, if any. */
export function sectionOf(
  doc: SectionsDocument,
  identity: string
): ConversationSectionRecord | undefined {
  const id = doc.placements[identity]?.section;
  return id ? doc.sections.find((section) => section.id === id) : undefined;
}

export type SectionedConversations<Item> = {
  /** One entry per section, in display order, each in the section's sort. */
  sections: { section: ConversationSectionRecord; items: Item[] }[];
  /** Everything else, in the order given. */
  recent: Item[];
};

function titleOf(item: { name?: string | null }): string {
  return (item.name ?? '').trim();
}

/** Split conversations into sections and Recent; `items` arrive in Recent's order. */
export function sectionConversations<
  Item extends Pick<
    AgentConversationEntity,
    'type' | 'id' | 'name' | 'updatedAt' | 'createdAt'
  >,
>(items: readonly Item[], doc: SectionsDocument): SectionedConversations<Item> {
  const byId = new Map(
    doc.sections.map((section) => [section.id, [] as Item[]])
  );
  const recent: Item[] = [];
  for (const item of items) {
    const id = doc.placements[conversationIdentity(item)]?.section;
    const bucket = id ? byId.get(id) : undefined;
    if (bucket) bucket.push(item);
    else recent.push(item);
  }
  return {
    sections: doc.sections.map((section) => ({
      section,
      items: sortSectionItems(byId.get(section.id) ?? [], section.sort),
    })),
    recent,
  };
}

export function sortSectionItems<
  Item extends Pick<
    AgentConversationEntity,
    'name' | 'updatedAt' | 'createdAt'
  >,
>(items: readonly Item[], sort: SectionSort): Item[] {
  return items.toSorted((a, b) => {
    if (sort === 'name')
      return titleOf(a).localeCompare(titleOf(b), undefined, {
        sensitivity: 'base',
        numeric: true,
      });
    if (sort === 'created')
      return (
        sortConversationTimestamp(b, 'created') -
        sortConversationTimestamp(a, 'created')
      );
    return (
      sortConversationTimestamp(b, 'updated') -
      sortConversationTimestamp(a, 'updated')
    );
  });
}

/** A section shows this many rows until the reader asks for the rest. */
export const SECTION_PAGE_SIZE = 10;

// --- Auto-organize ---------------------------------------------------------

/** A short, stable fingerprint of a title, to tell when it changed. */
export function titleHash(title: string): string {
  let hash = 5381;
  for (const char of title.trim().toLowerCase()) {
    hash = ((hash << 5) + hash + char.charCodeAt(0)) | 0;
  }
  return (hash >>> 0).toString(36);
}

export type OrganizeCandidate = { identity: string; title: string };

/**
 * Conversations auto-organize should read: titled, not placed by hand, and
 * new or retitled since it last read them. Untitled ones wait for a title.
 */
export function organizeCandidates<
  Item extends Pick<AgentConversationEntity, 'type' | 'id' | 'name'>,
>(items: readonly Item[], doc: SectionsDocument): OrganizeCandidate[] {
  const out: OrganizeCandidate[] = [];
  for (const item of items) {
    const title = titleOf(item);
    if (!title) continue;
    const identity = conversationIdentity(item);
    if (doc.placements[identity]?.by === 'user') continue;
    if (doc.classified[identity] === titleHash(title)) continue;
    out.push({ identity, title });
  }
  return out;
}

/** One model answer: a section (existing or new, by name) or none. */
export type OrganizeAssignment = { identity: string; section: string | null };

export const ORGANIZE_BATCH = 40;
/** A section is made on its own only for this many threads on one topic. */
export const NEW_SECTION_MIN_THREADS = 3;

export function organizePrompt(
  doc: SectionsDocument,
  batch: readonly OrganizeCandidate[]
): string {
  const existing = doc.sections.map((section) => section.name);
  return [
    'You file chat threads into a sidebar of named sections, by topic, using only the thread titles.',
    existing.length
      ? `Existing sections: ${JSON.stringify(existing)}.`
      : 'There are no sections yet.',
    `Put a thread in an existing section only if it clearly belongs. If at least ${NEW_SECTION_MIN_THREADS} threads in this list share one clear topic that no existing section covers, you may name a new section for them (1 to 3 words, Title Case). Otherwise use null and the thread stays in Recent. When unsure, use null.`,
    'Reply with JSON only: {"assignments":[{"id":"<id>","section":"<section name or null>"}]} covering every thread.',
    `Threads: ${JSON.stringify(batch.map((c, i) => ({ id: String(i), title: c.title.slice(0, 160) })))}`,
  ].join('\n');
}

/** Read the model's reply; anything malformed assigns nothing. */
export function parseOrganizeReply(
  reply: string,
  batch: readonly OrganizeCandidate[]
): OrganizeAssignment[] {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.assignments)) return [];
  const out: OrganizeAssignment[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.assignments) {
    if (!isRecord(raw)) continue;
    const candidate = batch[Number(raw.id)];
    if (!candidate || seen.has(candidate.identity)) continue;
    seen.add(candidate.identity);
    const section =
      typeof raw.section === 'string' ? cleanSectionName(raw.section) : '';
    out.push({ identity: candidate.identity, section: section || null });
  }
  return out;
}

/**
 * Apply a model's assignments. Hand placements stay as they are. A new
 * section is made only when enough threads in this answer name it. Every
 * thread read is remembered by title, so it is not read again unchanged.
 */
export function applyAssignments(
  doc: SectionsDocument,
  read: readonly OrganizeCandidate[],
  assignments: readonly OrganizeAssignment[],
  newId: () => string = crypto.randomUUID.bind(crypto)
): SectionsDocument {
  const counts = new Map<string, number>();
  for (const { section } of assignments) {
    if (!section || findSectionByName(doc, section)) continue;
    const key = section.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let next = doc;
  const placements = { ...doc.placements };
  const classified = { ...doc.classified };
  const titles = new Map(read.map((c) => [c.identity, c.title]));
  for (const { identity, section } of assignments) {
    if (next.placements[identity]?.by === 'user') continue;
    const title = titles.get(identity);
    if (title === undefined) continue;
    classified[identity] = titleHash(title);
    if (!section) continue;
    let target = findSectionByName(next, section);
    if (
      !target &&
      (counts.get(section.toLowerCase()) ?? 0) >= NEW_SECTION_MIN_THREADS
    ) {
      const made = createSection(next, section, newId());
      next = made.doc;
      target = findSectionByName(next, section);
    }
    if (!target) continue;
    placements[identity] = {
      section: target.id,
      by: 'auto',
      suggested: true,
    };
  }
  // Threads the model skipped were still read; do not ask again unchanged.
  for (const candidate of read) {
    classified[candidate.identity] ??= titleHash(candidate.title);
  }
  return {
    ...next,
    placements: capEntries({ ...next.placements, ...placements }),
    classified: capEntries(classified),
  };
}

function capEntries<T>(record: Record<string, T>): Record<string, T> {
  const entries = Object.entries(record);
  return entries.length <= MAX_TRACKED
    ? record
    : Object.fromEntries(entries.slice(entries.length - MAX_TRACKED));
}

/** Suggestions waiting for the user to keep or undo. */
export function suggestedIdentities(doc: SectionsDocument): string[] {
  return Object.entries(doc.placements)
    .filter(([, placement]) => placement.suggested)
    .map(([identity]) => identity);
}

// --- New chat in a section --------------------------------------------------

/** How long a "new chat in this section" click waits for its conversation. */
export const NEW_CHAT_CLAIM_MS = 10 * 60 * 1000;

/**
 * The conversation a "new chat in this section" click produced: the newest
 * one that did not exist at the click, was created after it, and is not yet
 * placed. Undefined while the chat has not been created.
 */
export function findNewConversation<
  Item extends Pick<AgentConversationEntity, 'type' | 'id' | 'createdAt'>,
>(
  items: readonly Item[],
  known: ReadonlySet<string>,
  sinceMs: number,
  doc: SectionsDocument
): Item | undefined {
  let best: Item | undefined;
  for (const item of items) {
    const identity = conversationIdentity(item);
    if (known.has(identity) || doc.placements[identity]) continue;
    const created = sortConversationTimestamp(item, 'created');
    if (created < sinceMs - 5000) continue;
    if (!best || created > sortConversationTimestamp(best, 'created'))
      best = item;
  }
  return best;
}
