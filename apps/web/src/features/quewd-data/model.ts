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
};

export type QuewdClient = { id: string; name: string };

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
  };
}

/**
 * The Library as a tree under one "Quewd" root. A folder's parent is the
 * folder whose path is its path minus the last segment; a folder with no such
 * parent is a top-level folder. Folders and files are sorted by name.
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
  for (const node of nodes.values()) {
    const cut = node.path.lastIndexOf('/');
    const parent = cut > 0 ? byPath.get(node.path.slice(0, cut)) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  for (const item of files) {
    const file = toFile(item);
    if (file.folderId) nodes.get(file.folderId)?.files.push(file);
  }
  const byName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  for (const node of nodes.values()) {
    node.children.sort(byName);
    node.files.sort(byName);
  }
  return roots.sort(byName);
}

/** Quewd clients (brands) for the Client filter; archived brands are left out. */
export function clientsFromBrands(brands: QuewdItem[]): QuewdClient[] {
  return brands
    .filter((b) => b.metadata.archived !== true)
    .map((b) => ({ id: b.quewdId, name: str(b.metadata.name) ?? b.quewdId }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type QuewdTaskRow = {
  id: string;
  number?: number;
  title: string;
  stage?: string;
  brandId?: string;
  deadline?: string;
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
