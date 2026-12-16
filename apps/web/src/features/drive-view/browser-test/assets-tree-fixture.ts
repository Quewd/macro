import type { QuewdItem } from '@app/features/quewd-data/model';

const CREATIONS = [101, 108, 57, 59, 62, 64, 67, 70, 72, 78, 79, 81, 82, 83];

/**
 * A made-up library the shape and size of a real one: 25,000 folders up to
 * eight levels deep, 1,027 of them clients, and 115,000 files, `loose` of them in
 * no listed folder and 4,025 in one. Rows carry a path and no parent id, as the live ones do.
 * No real names.
 */
export function assetsTreeFixture(loose = 220): {
  folders: QuewdItem[];
  files: QuewdItem[];
} {
  const folders: QuewdItem[] = [];
  const add = (path: string): string => {
    folders.push({
      quewdId: `f${folders.length}`,
      kind: 'folder',
      metadata: { name: path.slice(path.lastIndexOf('/') + 1), path },
    });
    return path;
  };

  const clients = add('Clients');
  for (let n = 1; n <= 1027; n++) {
    const client = add(`${clients}/client-${n}`);
    for (const kind of ['Finals', 'Raw', 'Work']) add(`${client}/${kind}`);
  }
  const portfolio = add(`${add('Sample Studio')}/Portfolio`);
  const updated = add(`${portfolio}/UPDATED 10.29`);
  const creations = add(`${updated}/110 - Sample Creations`);
  // Out of order, as the server sends them (by id).
  for (const n of CREATIONS) {
    const reel = add(
      `${creations}/${n} - Sample Recreation with a long name that does not fit`
    );
    add(`${add(`${add(`${reel}/work`)}/second cut`)}/Frames for review`);
  }
  for (let n = 1; n <= 120; n++) add(`Topic ${n}`);
  for (let n = 0; folders.length < 25_000; n++)
    add(`Topic ${(n % 120) + 1}/part ${n}`);

  const files: QuewdItem[] = [];
  const addFile = (id: string, name: string, folderId?: string) =>
    files.push({
      quewdId: id,
      kind: 'file',
      metadata: {
        name,
        type: 'video',
        size: 4000,
        ...(folderId ? { folderId } : {}),
      },
    });
  for (let n = 0; n < 110_975; n++)
    addFile(
      `file-${n}`,
      `Clip ${n}.mp4`,
      n < loose ? undefined : folders[n % folders.length]?.quewdId
    );
  const big = folders.find((folder) => folder.metadata.path === 'Topic 2');
  for (let n = 0; n < 4025; n++)
    addFile(`frame-${n}`, `Frame ${n}.mp4`, big?.quewdId);
  return { folders, files };
}
