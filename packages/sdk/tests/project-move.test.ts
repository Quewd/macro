import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { Quewd } from '../src/macro';

afterEach(() => mock.restore());

// An agent that can create a project and a task must also be able to file the
// project away: a folder moves into another folder through the same edit call
// the app's drag and drop uses.
function serveEdits() {
  const edits: { path: string; method: string; body: unknown }[] = [];
  const fetchMock = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      edits.push({
        path: new URL(request.url).pathname,
        method: request.method,
        body: request.method === 'GET' ? null : await request.json(),
      });
      return Response.json({ error: false, data: {} });
    },
    { preconnect: globalThis.fetch.preconnect },
  );
  spyOn(globalThis, 'fetch').mockImplementation(fetchMock);
  return edits;
}

function client() {
  return new Quewd({
    auth: { type: 'user', apiKey: 'mak_test' },
    hosts: { storage: 'https://storage.example.test' },
  });
}

test('move() files a project inside another project', async () => {
  const edits = serveEdits();
  const macro = client();

  await macro.projects.byId('client-folder').move(macro.projects.byId('clients'));

  const edit = edits.find((call) => call.path === '/v2/projects/client-folder');
  expect(edit?.method).toBe('PATCH');
  expect(edit?.body).toEqual({ projectParentId: 'clients' });
});

test('move(null) takes a project back to the top level', async () => {
  const edits = serveEdits();

  await client().projects.byId('client-folder').move(null);

  const edit = edits.find((call) => call.path === '/v2/projects/client-folder');
  expect(edit?.body).toEqual({ projectParentId: '' });
});
