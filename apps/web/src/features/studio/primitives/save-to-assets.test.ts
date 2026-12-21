import { err, ok } from 'neverthrow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioGeneration } from '../core/history';

const upload = vi.hoisted(() => ({
  uploadFile: vi.fn(),
  createProject: vi.fn(),
  assetsFolder: vi.fn(),
  setAssetsFolder: vi.fn(),
  linkDocument: vi.fn(),
  clearAssetsFolder: vi.fn(),
  getProject: vi.fn(),
}));

vi.mock('@core/util/upload', () => ({
  forceDssRuleset: () => 'dss',
  uploadFile: upload.uploadFile,
}));
vi.mock('@queries/storage/projects', () => ({
  createProject: upload.createProject,
}));
vi.mock('../queries/client', () => ({
  studioClient: {
    assetsFolder: upload.assetsFolder,
    setAssetsFolder: upload.setAssetsFolder,
    linkDocument: upload.linkDocument,
    clearAssetsFolder: upload.clearAssetsFolder,
  },
}));
vi.mock('@service-storage/client', () => ({
  storageServiceClient: { projects: { getProject: upload.getProject } },
}));

const { saveToAssets } = await import('./save-to-assets');

const GENERATION: StudioGeneration = {
  id: 'gen-1',
  tool: 'image',
  model: 'nano-banana',
  mediaType: 'image',
  prompt: 'A paper boat on a still lake',
  aspectRatio: '1:1',
  url: 'https://static.example.test/boat.png',
  staticFileId: 'static-1',
  width: 1024,
  height: 1024,
  documentId: null,
  createdAt: '2026-12-21T12:00:00Z',
};

describe('saveToAssets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['png'], { type: 'image/png' })))
    );
    upload.uploadFile.mockResolvedValue({
      failed: false,
      destination: 'dss',
      type: 'document',
      documentId: 'doc-1',
    });
    upload.linkDocument.mockResolvedValue(
      ok({ ...GENERATION, documentId: 'doc-1' })
    );
  });

  it('uploads into the remembered Studio folder and links the copy', async () => {
    upload.assetsFolder.mockResolvedValue(ok('folder-1'));
    const result = await saveToAssets(GENERATION);
    expect(result._unsafeUnwrap().documentId).toBe('doc-1');
    expect(upload.createProject).not.toHaveBeenCalled();
    const [file, , options] = upload.uploadFile.mock.calls[0]!;
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe('a-paper-boat-on-a-still-gen-1.png');
    expect(options).toMatchObject({ projectId: 'folder-1' });
    expect(upload.linkDocument).toHaveBeenCalledWith('gen-1', 'doc-1');
  });

  it('makes the Studio folder once and remembers it', async () => {
    upload.assetsFolder.mockResolvedValue(ok(null));
    upload.createProject.mockResolvedValue('folder-new');
    upload.setAssetsFolder.mockResolvedValue(ok('folder-new'));
    await saveToAssets(GENERATION);
    expect(upload.createProject).toHaveBeenCalledWith({
      name: 'Studio',
      source: 'studio',
    });
    expect(upload.setAssetsFolder).toHaveBeenCalledWith('folder-new');
    expect(upload.uploadFile.mock.calls[0]![2]).toMatchObject({
      projectId: 'folder-new',
    });
  });

  it('saves into the folder another device saved first', async () => {
    upload.assetsFolder.mockResolvedValue(ok(null));
    upload.createProject.mockResolvedValue('folder-mine');
    upload.setAssetsFolder.mockResolvedValue(ok('folder-theirs'));
    await saveToAssets(GENERATION);
    expect(upload.uploadFile.mock.calls[0]![2]).toMatchObject({
      projectId: 'folder-theirs',
    });
  });

  it('makes no folder when the saved folder cannot be read', async () => {
    upload.assetsFolder.mockResolvedValue(err([{ code: 'SERVER_ERROR' }]));
    expect((await saveToAssets(GENERATION))._unsafeUnwrapErr()).toEqual({
      kind: 'folder',
    });
    expect(upload.createProject).not.toHaveBeenCalled();
    expect(upload.uploadFile).not.toHaveBeenCalled();
  });

  it('makes a new folder once when the saved one was deleted in Assets', async () => {
    upload.assetsFolder
      .mockResolvedValueOnce(ok('folder-gone'))
      .mockResolvedValueOnce(ok(null));
    upload.getProject.mockResolvedValue(err([{ code: 'NOT_FOUND' }]));
    upload.clearAssetsFolder.mockResolvedValue(ok({}));
    upload.createProject.mockResolvedValue('folder-new');
    upload.setAssetsFolder.mockResolvedValue(ok('folder-new'));
    upload.uploadFile.mockResolvedValueOnce({ failed: true });
    const result = await saveToAssets(GENERATION);
    expect(result._unsafeUnwrap().documentId).toBe('doc-1');
    expect(upload.clearAssetsFolder).toHaveBeenCalledWith('folder-gone');
    expect(upload.uploadFile.mock.calls[1]![2]).toMatchObject({
      projectId: 'folder-new',
    });
  });

  it('keeps the folder when an upload fails for another reason', async () => {
    upload.assetsFolder.mockResolvedValue(ok('folder-1'));
    upload.getProject.mockResolvedValue(
      ok({ projectMetadata: { deletedAt: null } })
    );
    upload.uploadFile.mockResolvedValue({ failed: true });
    expect((await saveToAssets(GENERATION))._unsafeUnwrapErr()).toEqual({
      kind: 'upload',
    });
    expect(upload.clearAssetsFolder).not.toHaveBeenCalled();
    expect(upload.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('reports each failed step and never links a failed upload', async () => {
    upload.assetsFolder.mockResolvedValue(ok('folder-1'));
    upload.getProject.mockResolvedValue(
      ok({ projectMetadata: { deletedAt: null } })
    );
    upload.uploadFile.mockResolvedValue({ failed: true });
    expect((await saveToAssets(GENERATION))._unsafeUnwrapErr()).toEqual({
      kind: 'upload',
    });
    expect(upload.linkDocument).not.toHaveBeenCalled();

    upload.uploadFile.mockResolvedValue({
      failed: false,
      destination: 'dss',
      type: 'document',
      documentId: 'doc-1',
    });
    upload.linkDocument.mockResolvedValue(err([{ code: 'NOT_FOUND' }]));
    expect((await saveToAssets(GENERATION))._unsafeUnwrapErr()).toEqual({
      kind: 'link',
    });
  });
});
