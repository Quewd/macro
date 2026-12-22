/** Pure shapes and grouping for Quewd link rows (no network, no UI). */

export type QuewdKind = 'brand' | 'project' | 'folder' | 'file' | 'task';

/** One link row as `/quewd/items` returns it. */
export type QuewdItem = {
  quewdId: string;
  kind: QuewdKind;
  metadata: Record<string, unknown>;
};

export type QuewdFolderNode = {
  id: string;
  name: string;
  path: string;
  children: QuewdFolderNode[];
  files: QuewdFile[];
};

export type QuewdFile = {
  id: string;
  name: string;
  type: string;
  mime?: string;
  size: number;
  folderId?: string;
  /** When the file last changed, if the library said. */
  modified?: string;
  /** When the file was made, if the library said. */
  created?: string;
  /** The person starred it in Quewd. */
  starred?: boolean;
};

export type QuewdClient = { id: string; name: string };

/**
 * One collator for every name sort: `localeCompare` builds one per pair.
 * Numbers sort by value, so 57 comes before 101.
 */
const nameCollator = new Intl.Collator(undefined, { numeric: true });
export const compareNames = (a: { name: string }, b: { name: string }) =>
  nameCollator.compare(a.name, b.name);

const str = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : undefined;

export function toFile(item: QuewdItem): QuewdFile {
  const m = item.metadata;
  return {
    id: item.quewdId,
    name: str(m.name) ?? item.quewdId,
    type: str(m.type) ?? 'document',
    mime: str(m.mime),
    size: typeof m.size === 'number' ? m.size : 0,
    folderId: str(m.folderId),
    // The library's own dates; the day it was imported when it sent none.
    modified:
      str(m.modifiedAt) ??
      str(m.updatedAt) ??
      str(m.createdAt) ??
      str(m.importedAt),
    created: str(m.createdAt) ?? str(m.importedAt),
    starred: m.starred === true,
  };
}

/**
 * The Library as a tree. A folder's parent is the folder named by its
 * `parentId` when the row has one, else the folder whose path is its path
 * minus the last segment; a folder with no such parent is a top-level folder. Folders and files are sorted by name.
 */
export function buildFolderTree(
  folders: QuewdItem[],
  files: QuewdItem[]
): QuewdFolderNode[] {
  const nodes = new Map<string, QuewdFolderNode>();
  const byPath = new Map<string, QuewdFolderNode>();
  for (const f of folders) {
    const path = str(f.metadata.path) ?? str(f.metadata.name) ?? f.quewdId;
    const node: QuewdFolderNode = {
      id: f.quewdId,
      name: str(f.metadata.name) ?? path,
      path,
      children: [],
      files: [],
    };
    nodes.set(node.id, node);
    byPath.set(path, node);
  }
  const roots: QuewdFolderNode[] = [];
  const seenParent = new Set<string>();
  const parentOf = new Map<QuewdFolderNode, QuewdFolderNode>();
  for (const f of folders) {
    const node = nodes.get(f.quewdId);
    if (!node || seenParent.has(node.id)) continue;
    seenParent.add(node.id);
    // The parent's id, when the row has it, tells twins of one name apart; a
    // row without it falls back to its path.
    const parentId = str(f.metadata.parentId);
    const byId = parentId ? nodes.get(parentId) : undefined;
    const cut = node.path.lastIndexOf('/');
    const viaPath = cut > 0 ? byPath.get(node.path.slice(0, cut)) : undefined;
    const parent = byId && byId !== node ? byId : viaPath;
    if (parent && parent !== node) {
      parent.children.push(node);
      parentOf.set(node, parent);
    } else roots.push(node);
  }
  // A folder cycle (bad parent ids) would hang off nothing; hoist one member of
  // each so no folder is unreachable.
  const reached = new Set<string>();
  const reach = (n: QuewdFolderNode) => {
    if (reached.has(n.id)) return;
    reached.add(n.id);
    n.children.forEach(reach);
  };
  roots.forEach(reach);
  for (const node of nodes.values()) {
    if (reached.has(node.id)) continue;
    const parent = parentOf.get(node);
    if (parent) parent.children = parent.children.filter((c) => c !== node);
    roots.push(node);
    reach(node);
  }
  for (const item of files) {
    const file = toFile(item);
    if (file.folderId) nodes.get(file.folderId)?.files.push(file);
  }
  const byName = compareNames;
  for (const node of nodes.values()) {
    node.children.sort(byName);
    node.files.sort(byName);
  }
  return roots.sort(byName);
}

const isClientsRoot = (node: QuewdFolderNode) =>
  node.path === node.name && node.name.trim().toLowerCase() === 'clients';

export type QuewdCategories = {
  /** Files in no listed folder (no folder at all, or one that is not listed). */
  projectFiles: QuewdFile[];
  /** Folders directly inside the imported top folder "Clients". */
  clients: QuewdFolderNode[];
  /** Files sitting directly in "Clients" (shown there so none vanish). */
  clientFiles: QuewdFile[];
  /** Every other imported top-level folder, including one named "Quewd". */
  projects: QuewdFolderNode[];
};

/**
 * Sorts the imported tree into the Assets categories, the same rule as the
 * V2 folders (`splitAssetCategories`): children of the top folder "Clients"
 * are client folders, every other top-level folder is a project.
 *
 * This is the one place imported rows are combined into category lists. A
 * later merge of an imported file link with a native V2 document carrying the
 * same quewd.com file id goes here (`QuewdFile.id` is that id and stays on
 * every row, as `data-quewd-file` in the sidebar). Not built: the document
 * field does not exist yet.
 */
export function splitQuewdCategories(
  roots: readonly QuewdFolderNode[]
): QuewdCategories {
  const clients: QuewdFolderNode[] = [];
  const clientFiles: QuewdFile[] = [];
  const projects: QuewdFolderNode[] = [];
  for (const node of roots) {
    if (isClientsRoot(node)) {
      // Loops, not push(...list): a huge list would overflow the call stack.
      for (const child of node.children) clients.push(child);
      for (const file of node.files) clientFiles.push(file);
    } else projects.push(node);
  }
  const byName = compareNames;
  return {
    clients: clients.sort(byName),
    clientFiles: clientFiles.sort(byName),
    projects,
    projectFiles: [],
  };
}

/** Keeps folders whose name matches, or that hold a match; a match keeps its subtree. */
export function filterQuewdTree(
  nodes: readonly QuewdFolderNode[],
  query: string
): QuewdFolderNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return nodes as QuewdFolderNode[];
  const out: QuewdFolderNode[] = [];
  for (const node of nodes) {
    if (node.name.toLowerCase().includes(needle)) out.push(node);
    else {
      const children = filterQuewdTree(node.children, needle);
      const files = node.files.filter((f) =>
        f.name.toLowerCase().includes(needle)
      );
      if (children.length || files.length)
        out.push({ ...node, children, files });
    }
  }
  return out;
}

/** A folder search that would draw more rows than this opens no branch. */
const AUTO_OPEN_ROWS = 200;

/**
 * The folders a search opens: those with a match somewhere inside. A search
 * that matches much of a large library opens none, so its rows are not all
 * drawn at once.
 */
export function foldersAboveMatches(
  nodes: readonly QuewdFolderNode[],
  query: string
): ReadonlySet<string> {
  const needle = query.trim().toLowerCase();
  const open = new Set<string>();
  if (!needle) return open;
  let rows = 0;
  const holdsMatch = (node: QuewdFolderNode, whole: boolean): boolean => {
    const matched = node.name.toLowerCase().includes(needle);
    // A match keeps its whole subtree (`filterQuewdTree`), so all its rows.
    const keepsAll = whole || matched;
    const holding = node.children.filter((child) =>
      holdsMatch(child, keepsAll)
    ).length;
    if (holding > 0) {
      open.add(node.id);
      rows += keepsAll ? node.children.length : holding;
    }
    return holding > 0 || matched;
  };
  for (const node of nodes) holdsMatch(node, false);
  return rows > AUTO_OPEN_ROWS ? new Set() : open;
}

/**
 * Names that a V2 folder and an imported folder share in one category. Both
 * are shown; this only reports the overlap.
 */
export function sharedFolderNames(
  v2Names: readonly string[],
  imported: readonly QuewdFolderNode[]
): string[] {
  const mine = new Set(v2Names.map((n) => n.trim().toLowerCase()));
  return imported
    .map((n) => n.name)
    .filter((n) => mine.has(n.trim().toLowerCase()));
}

/** Quewd clients (brands) for the Client filter; archived brands are left out. */
export function clientsFromBrands(brands: QuewdItem[]): QuewdClient[] {
  return brands
    .filter((b) => b.metadata.archived !== true)
    .map((b) => ({ id: b.quewdId, name: str(b.metadata.name) ?? b.quewdId }))
    .sort(compareNames);
}

export type QuewdTaskRow = {
  id: string;
  number?: number;
  title: string;
  stage?: string;
  brandId?: string;
  deadline?: string;
  /** When quewd.com last changed it; Past lists the newest first. */
  updatedAt?: string;
};

export function toTask(item: QuewdItem): QuewdTaskRow {
  const m = item.metadata;
  return {
    id: item.quewdId,
    number: typeof m.number === 'number' ? m.number : undefined,
    title: str(m.title) ?? item.quewdId,
    stage: str(m.stage),
    brandId: str(m.brandId),
    deadline: str(m.deadline),
    updatedAt: str(m.updatedAt),
  };
}

/** Tasks for one client, or all of them when no client is picked. */
export function tasksForClient(
  tasks: QuewdItem[],
  clientId: string | undefined
): QuewdTaskRow[] {
  return tasks
    .map(toTask)
    .filter((t) => clientId === undefined || t.brandId === clientId);
}

/** Legacy Quew's tabs and Active's slices, as the client list reads them. */
export type QuewdTaskScope = 'active' | 'past';
export type QuewdTaskSlice = 'all' | 'late' | 'incomplete' | 'delivered';

const stageKey = (stage: string | undefined) =>
  (stage ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Stage names that mean the work is finished. quewd.com sends only the
 * stage's name, which a workspace can rename, so this list errs toward Past:
 * a finished task under Active is the failure that must not happen.
 */
const FINISHED_STAGES = new Set([
  'complete',
  'completed',
  'done',
  'approved',
  'posted',
  'archive',
  'archived',
  'canceled',
  'cancelled',
]);
const CANCELED_STAGES = new Set(['canceled', 'cancelled']);
const DELIVERED_STAGES = new Set([
  'delivered',
  'client approval',
  'client review',
  'ready to review',
  'in review',
]);

/** Whether a Quewd task belongs under Past (finished or canceled). */
export function isFinishedQuewdTask(task: QuewdTaskRow): boolean {
  return FINISHED_STAGES.has(stageKey(task.stage));
}

function isLateDeadline(deadline: string | undefined, now: number) {
  if (!deadline) return false;
  const time = Date.parse(deadline);
  return Number.isFinite(time) && time < now;
}

/**
 * A client's tasks for a tab and slice, as legacy lists them: Active is the
 * open work (Late, Incomplete and Delivered are slices of it, Late and
 * Incomplete leaving delivered work out); Past is completed, then canceled.
 */
export function quewdClientTaskRows(
  tasks: QuewdItem[],
  clientId: string | undefined,
  scope: QuewdTaskScope,
  slice: QuewdTaskSlice = 'all',
  now = Date.now()
): QuewdTaskRow[] {
  const rows = tasksForClient(tasks, clientId);
  if (scope === 'past') {
    const past = rows.filter(isFinishedQuewdTask);
    const canceled = (row: QuewdTaskRow) =>
      CANCELED_STAGES.has(stageKey(row.stage)) ? 1 : 0;
    const time = (row: QuewdTaskRow) => Date.parse(row.updatedAt ?? '') || 0;
    return past.sort((a, b) => canceled(a) - canceled(b) || time(b) - time(a));
  }
  const open = rows.filter((row) => !isFinishedQuewdTask(row));
  if (slice === 'all') return open;
  const delivered = (row: QuewdTaskRow) =>
    DELIVERED_STAGES.has(stageKey(row.stage));
  if (slice === 'delivered') return open.filter(delivered);
  const undelivered = open.filter((row) => !delivered(row));
  return slice === 'late'
    ? undelivered.filter((row) => isLateDeadline(row.deadline, now))
    : undelivered.filter((row) => !row.deadline);
}

/**
 * Folders and files as the sidebar's category lists, built from the link
 * rows. The one place rows are combined: a future merge with native V2
 * documents of the same quewd.com file id goes here too.
 */
export function buildQuewdCategories(
  folders: QuewdItem[],
  files: QuewdItem[]
): QuewdCategories {
  const roots = buildFolderTree(folders, files);
  const listed = new Set(folders.map((f) => f.quewdId));
  // A file in no folder, or in one that is not listed, has no row to hang on;
  // it goes at the foot of Projects so no file row is hidden.
  const loose = files
    .map(toFile)
    .filter((f) => !f.folderId || !listed.has(f.folderId))
    .sort(compareNames);
  return { ...splitQuewdCategories(roots), projectFiles: loose };
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

/**
 * The file type (extension, lower case) of an imported file: the name's own
 * extension first, else what its mime says, else its coarse `type`.
 */
export function quewdFileExtension(file: QuewdFile): string {
  const name = file.name;
  const cut = name.lastIndexOf('.');
  if (cut > 0 && cut < name.length - 1) {
    const ext = name.slice(cut + 1).toLowerCase();
    if (/^[a-z0-9]{1,6}$/.test(ext)) return ext;
  }
  const mime = (file.mime ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  const viaMime = MIME_EXTENSIONS[mime];
  if (viaMime) return viaMime;
  const coarse =
    mime.startsWith('image/') || file.type === 'image'
      ? 'jpg'
      : mime.startsWith('video/') || file.type === 'video'
        ? 'mp4'
        : mime.startsWith('audio/') || file.type === 'audio'
          ? 'mp3'
          : mime.startsWith('text/')
            ? 'txt'
            : '';
  return coarse;
}
