/** Clients (Quewd brands) out of the imported link rows: pure, no network, no UI. */
import { compareNames, type QuewdItem } from '@app/features/quewd-data/model';

const str = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : undefined;

export type Client = {
  id: string;
  name: string;
  slug?: string;
  archived: boolean;
  /** The CRM company the brand was filed as, when there is one. */
  companyId?: string;
};

export type ClientCard = Client & { projectCount: number };

export type ClientProject = { id: string; name: string };

/** The row as the person sees it: their own edits (`local`) over the import. */
function seen(item: QuewdItem): Record<string, unknown> {
  const { local, ...rest } = item.metadata as Record<string, unknown>;
  const mine =
    local && typeof local === 'object'
      ? Object.fromEntries(
          Object.entries(local as Record<string, unknown>).filter(
            ([, v]) => v !== null && v !== undefined
          )
        )
      : {};
  return { ...rest, ...mine };
}

const yes = (v: unknown) => v === true || v === 'true';

export function toClient(item: QuewdItem): Client {
  const m = seen(item);
  return {
    id: item.quewdId,
    name: str(m.name)?.trim() || item.quewdId,
    slug: str(m.slug),
    archived: yes(m.archived),
    companyId: str(m.companyId),
  };
}

/** A live project of a client: not archived, not in Trash. */
function liveProjectOf(p: QuewdItem): { brand?: string; name: string } | null {
  const m = seen(p);
  if (yes(m.archived) || yes(m.hidden)) return null;
  return { brand: str(m.brandId), name: str(m.name) ?? p.quewdId };
}

/** The Clients page: every client not archived, by name, with its project count. */
export function clientCards(
  brands: readonly QuewdItem[],
  projects: readonly QuewdItem[]
): ClientCard[] {
  const counts = new Map<string, number>();
  for (const p of projects) {
    const brand = liveProjectOf(p)?.brand;
    if (brand) counts.set(brand, (counts.get(brand) ?? 0) + 1);
  }
  return brands
    .map(toClient)
    .filter((c) => !c.archived)
    .map((c) => ({ ...c, projectCount: counts.get(c.id) ?? 0 }))
    .sort(compareNames);
}

/** One client by id, archived ones included (an old link still opens). */
export function findClient(
  brands: readonly QuewdItem[],
  id: string
): Client | undefined {
  const row = brands.find((b) => b.quewdId === id);
  return row ? toClient(row) : undefined;
}

/** A client's projects (quewd.com's projects of that brand), by name. */
export function clientProjects(
  projects: readonly QuewdItem[],
  brandId: string
): ClientProject[] {
  return projects
    .flatMap((p) => {
      const live = liveProjectOf(p);
      return live?.brand === brandId
        ? [{ id: p.quewdId, name: live.name }]
        : [];
    })
    .sort(compareNames);
}

const norm = (s: string) => s.trim().toLowerCase();

/** A folder as the person sees it: their own edits first. */
const pathOf = (f: QuewdItem) => {
  const local = f.metadata.local as Record<string, unknown> | undefined;
  return str(local?.path) ?? str(f.metadata.path) ?? '';
};
const hidden = (f: QuewdItem) => {
  const local = f.metadata.local as Record<string, unknown> | undefined;
  return local?.hidden === 'true' || local?.hidden === true;
};

/**
 * The client's Assets folder: the one folder directly inside "Clients" named
 * like the client, case and outer spaces ignored. Never by slug, never a
 * guess: two folders of that name is no folder. The server's portal uses the
 * same rule (`import_quewd::portal::client_folder`).
 */
export function clientFolderId(
  client: Pick<Client, 'name'>,
  folders: readonly QuewdItem[]
): string | undefined {
  const underClients = (path: string) => {
    const cut = path.indexOf('/');
    if (cut < 0) return undefined;
    const rest = path.slice(cut + 1);
    if (norm(path.slice(0, cut)) !== 'clients' || rest.includes('/'))
      return undefined;
    return norm(rest);
  };
  const want = norm(client.name);
  if (!want) return undefined;
  const hits = folders.filter(
    (f) => !hidden(f) && underClients(pathOf(f)) === want
  );
  return hits.length === 1 ? hits[0].quewdId : undefined;
}

/** The folders directly inside one folder, by name. */
export function childFolders(
  parentId: string,
  folders: readonly QuewdItem[]
): ClientProject[] {
  const parent = folders.find((f) => f.quewdId === parentId);
  if (!parent) return [];
  const base = `${pathOf(parent)}/`;
  return folders
    .filter((f) => {
      if (hidden(f) || f.quewdId === parentId) return false;
      if (str(f.metadata.parentId) === parentId) return true;
      const path = pathOf(f);
      return path.startsWith(base) && !path.slice(base.length).includes('/');
    })
    .map((f) => ({
      id: f.quewdId,
      name: str(f.metadata.name) ?? pathOf(f).slice(base.length),
    }))
    .sort(compareNames);
}

/**
 * A client's projects with the Assets folder each one has: quewd.com's
 * projects first, matched to a folder by name, then folders no project names.
 */
export function projectsWithFolders(
  projects: readonly ClientProject[],
  folders: readonly ClientProject[]
): { name: string; projectId?: string; folderId?: string }[] {
  const byName = new Map(folders.map((f) => [norm(f.name), f]));
  const used = new Set<string>();
  const out: { name: string; projectId?: string; folderId?: string }[] = [];
  for (const p of projects) {
    const folder = byName.get(norm(p.name));
    if (folder) used.add(folder.id);
    out.push({ name: p.name, projectId: p.id, folderId: folder?.id });
  }
  for (const f of folders)
    if (!used.has(f.id)) out.push({ name: f.name, folderId: f.id });
  return out.sort(compareNames);
}

export type PortalStatus = 'toReview' | 'approved';

export type PortalFile = {
  id: string;
  name: string;
  size: number;
  status: PortalStatus;
};

export type PortalView = {
  client: string;
  projects: { name: string; files: PortalFile[] }[];
  files: PortalFile[];
  truncated: boolean;
};

export type PortalFilter = 'all' | PortalStatus;

/** The portal's projects and loose files under one status tab; empty projects stay under All. */
export function filterPortal(view: PortalView, filter: PortalFilter) {
  const keep = (f: PortalFile) => filter === 'all' || f.status === filter;
  return {
    projects: view.projects
      .map((p) => ({ ...p, files: p.files.filter(keep) }))
      .filter((p) => filter === 'all' || p.files.length > 0),
    files: view.files.filter(keep),
  };
}

/** How many of the portal's files sit under each status tab. */
export function portalCounts(view: PortalView): Record<PortalFilter, number> {
  const all = [...view.projects.flatMap((p) => p.files), ...view.files];
  return {
    all: all.length,
    toReview: all.filter((f) => f.status === 'toReview').length,
    approved: all.filter((f) => f.status === 'approved').length,
  };
}

/** The address a client opens: `<origin>/portal/<token>`. */
export const portalUrl = (origin: string, token: string) =>
  `${origin.replace(/\/+$/, '')}/portal/${encodeURIComponent(token)}`;
