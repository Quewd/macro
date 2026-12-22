import { describe, expect, test } from 'bun:test';
import type {
  StudioGeneration as Row,
  StudioHistoryData,
} from '../../../generated/cognition/types.gen';
import type { QuewdClient } from '../../utils/client';
import { Channel } from '../channels/channel';
import { Document } from '../documents/document';
import { StaticImage } from '../images/image';
import { Project } from '../projects/project';
import { StudioNamespace } from './namespace';

const STATIC_FILES = 'https://static.example';

function row(id: string, createdAt: string): Row {
  return {
    id,
    tool: 'image',
    mediaType: 'image',
    model: 'nano-banana',
    prompt: `prompt ${id}`,
    url: `${STATIC_FILES}/file/sf-${id}`,
    staticFileId: `sf-${id}`,
    width: 768,
    height: 1024,
    aspectRatio: '3:4',
    createdAt,
  };
}

function fakeClient(cognition: Record<string, unknown>): QuewdClient {
  return {
    hosts: { 'static-files': STATIC_FILES },
    webAppUrl: 'https://app.example',
    cognition,
  } as unknown as QuewdClient;
}

// Load order: channels first breaks the documents/tasks import cycle.
void Channel;

describe('studio', () => {
  test('generateImage sends typed references and returns a generation', async () => {
    const bodies: unknown[] = [];
    const client = fakeClient({
      studioGenerateImage: async ({ body }: { body: unknown }) => {
        bodies.push(body);
        return { data: row('g1', '2026-12-21T10:00:00Z') };
      },
    });
    const made = await new StudioNamespace(client).generateImage({
      prompt: 'a blue mug',
      aspectRatio: 'portrait',
      referenceImages: [
        Document.byId(client, 'doc'),
        StaticImage.byId(client, 'up'),
      ],
    });
    expect(bodies).toEqual([
      {
        prompt: 'a blue mug',
        aspectRatio: 'portrait',
        referenceImages: [
          { type: 'document', id: 'doc' },
          { type: 'staticFile', id: 'up' },
        ],
      },
    ]);
    expect(made.id).toBe('g1');
    expect(made.image?.toJSON()).toMatchObject({
      id: 'sf-g1',
      width: 768,
      height: 1024,
    });
    expect(made.document).toBeUndefined();
  });

  test('history pages with the last row as the cursor and honours maxItems', async () => {
    const queries: StudioHistoryData['query'][] = [];
    const pages = [
      {
        generations: [
          row('a', '2026-12-21T03:00:00Z'),
          row('b', '2026-12-21T02:00:00Z'),
        ],
        hasMore: true,
      },
      { generations: [row('c', '2026-12-21T01:00:00Z')], hasMore: false },
    ];
    const client = fakeClient({
      studioHistory: async ({
        query,
      }: {
        query: StudioHistoryData['query'];
      }) => {
        queries.push(query);
        return { data: pages[queries.length - 1] };
      },
    });
    const studio = new StudioNamespace(client);
    const ids: string[] = [];
    for await (const item of studio.history({ tool: 'image', pageSize: 2 }))
      ids.push(item.id);
    expect(ids).toEqual(['a', 'b', 'c']);
    expect(queries).toEqual([
      { tool: 'image', limit: 2 },
      {
        tool: 'image',
        limit: 2,
        beforeCreatedAt: '2026-12-21T02:00:00Z',
        beforeId: 'b',
      },
    ]);

    queries.length = 0;
    const first: string[] = [];
    for await (const item of studio.history({ maxItems: 1 }))
      first.push(item.id);
    expect(first).toEqual(['a']);
    expect(queries).toHaveLength(1);
    expect(() => studio.history({ bogus: true } as never)).toThrow();
  });

  test('linkDocument and delete act on the generation by handle', async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      studioLinkDocument: async (opts: unknown) => {
        calls.push(['link', opts]);
        return {
          data: { ...row('g1', '2026-12-21T10:00:00Z'), documentId: 'doc' },
        };
      },
      studioDeleteGeneration: async (opts: unknown) => {
        calls.push(['delete', opts]);
        return { data: undefined };
      },
      studioGenerateImage: async () => ({
        data: row('g1', '2026-12-21T10:00:00Z'),
      }),
    });
    const made = await new StudioNamespace(client).generateImage({
      prompt: 'x',
    });
    const linked = await made.linkDocument(Document.byId(client, 'doc'));
    expect(linked.document?.id).toBe('doc');
    await linked.delete();
    expect(calls).toEqual([
      ['link', { path: { id: 'g1' }, body: { documentId: 'doc' } }],
      ['delete', { path: { id: 'g1' } }],
    ]);
  });

  test('a handle by id deletes without details', async () => {
    const calls: unknown[] = [];
    const client = fakeClient({
      studioDeleteGeneration: async (opts: unknown) => {
        calls.push(opts);
        return { data: undefined };
      },
    });
    const handle = new StudioNamespace(client).byId('saved');
    expect(handle.prompt).toBeUndefined();
    await handle.delete();
    expect(calls).toEqual([{ path: { id: 'saved' } }]);
  });

  test('assets folder: read, keep the first saved, clear', async () => {
    let saved: string | null = null;
    const client = fakeClient({
      studioGetAssetsFolder: async () => ({ data: { folderId: saved } }),
      studioPutAssetsFolder: async ({
        body,
      }: {
        body: { folderId: string };
      }) => {
        saved ??= body.folderId;
        return { data: { folderId: saved } };
      },
      studioClearAssetsFolder: async ({
        body,
      }: {
        body: { folderId: string };
      }) => {
        if (saved === body.folderId) saved = null;
        return { data: undefined };
      },
    });
    const studio = new StudioNamespace(client);
    expect(await studio.assetsFolder()).toBeUndefined();
    const first = Project.byId(client, 'p1');
    expect(await studio.setAssetsFolder(first)).toBe(first);
    expect((await studio.setAssetsFolder(Project.byId(client, 'p2'))).id).toBe(
      'p1',
    );
    await studio.clearAssetsFolder(first);
    expect(await studio.assetsFolder()).toBeUndefined();
  });

  test('generateImage keeps an image whose History row failed, with no second charge', async () => {
    const made = row('g9', '2026-12-21T10:00:00Z');
    const pending = {
      generationId: 'g9',
      staticFileId: 'sf-g9',
      url: made.url,
      prompt: made.prompt,
      documentId: 'doc-1',
    };
    const calls: string[] = [];
    const client = fakeClient({
      studioGenerateImage: async () => {
        calls.push('generate');
        return {
          error: {
            code: 'history_unavailable',
            error: 'down',
            record: pending,
          },
          response: new Response(null, { status: 503 }),
        };
      },
      studioRecord: async ({ body }: { body: unknown }) => {
        calls.push('record');
        expect(body).toEqual(pending);
        return { data: { ...made, documentId: 'doc-1' } };
      },
    });
    const kept = await new StudioNamespace(client).generateImage({
      prompt: made.prompt,
    });
    expect(calls).toEqual(['generate', 'record']);
    expect(kept.id).toBe('g9');
  });

  test('saveToAssets copies a row on the server', async () => {
    const client = fakeClient({
      studioSaveToAssets: async ({ path }: { path: { id: string } }) => ({
        data: { ...row(path.id, '2026-12-21T10:00:00Z'), documentId: 'doc-1' },
      }),
    });
    const saved = await new StudioNamespace(client).byId('g1').saveToAssets();
    expect(saved.id).toBe('g1');
  });
});
