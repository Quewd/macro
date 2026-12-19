import { afterEach, describe, expect, test } from 'bun:test';
import { Quewd } from '../src/macro';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const SESSION = '0198a4cc-e138-7670-a308-a6b766602700';
const EXECUTION = '0198a4cc-e138-7670-a308-a6b766602788';
const DOC = '0198a4cc-e138-7670-a308-a6b766602799';

function quewdAnswering(outcome: unknown) {
  const requests: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = (async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    requests.push({ url: request.url, body: await request.clone().json() });
    return Response.json(outcome);
  }) as typeof fetch;
  const macro = new Quewd({
    token: 'test-token',
    hosts: { 'agent-harness': 'https://agent.example.test' },
    webAppUrl: 'https://quewd.com',
  });
  const execution = macro.agentSessions
    .byId(SESSION)
    .codeExecutions.byId(EXECUTION);

  return { macro, execution, requests };
}

describe('macro.ui', () => {
  test('opens an item beside the agent, sending its app path only', async () => {
    const { macro, execution, requests } = quewdAnswering({
      status: 'sent',
      commandId: '0198a4cc-e138-7670-a308-a6b7666027aa',
    });

    const result = await macro.ui.open(execution, macro.documents.byId(DOC));

    expect(result).toEqual({
      status: 'sent',
      url: `https://quewd.com/app/md/${DOC}`,
    });
    expect(requests).toEqual([
      {
        url: `https://agent.example.test/agent-sessions/${SESSION}/ui-commands`,
        body: { executionId: EXECUTION, path: `/md/${DOC}` },
      },
    ]);
  });

  test('opens a channel message at its place in the channel', async () => {
    const { macro, execution, requests } = quewdAnswering({
      status: 'sent',
      commandId: '0198a4cc-e138-7670-a308-a6b7666027aa',
    });
    const message = macro.channels.byId('c1').message('m1');

    const result = await macro.ui.open(execution, message);

    expect(result.url).toBe(
      'https://quewd.com/app/channel/c1?channel_message_id=m1',
    );
    expect(requests[0]?.body).toEqual({
      executionId: EXECUTION,
      path: '/channel/c1?channel_message_id=m1',
    });
  });

  test('answers no_client and declined with the link to reply with', async () => {
    const link = 'https://quewd.com/app/tasks?s0.tasks.tab=mine';

    const none = quewdAnswering({ status: 'no_client' });
    const noClient = await none.macro.ui.open(
      none.execution,
      none.macro.ui.link(link),
    );
    const refused = quewdAnswering({
      status: 'declined',
      reason: 'rate_limited',
    });
    const declined = await refused.macro.ui.open(
      refused.execution,
      refused.macro.ui.link(link),
      { placement: 'new' },
    );

    expect(noClient).toEqual({ status: 'no_client', url: link });
    expect(declined).toEqual({
      status: 'declined',
      reason: 'rate_limited',
      url: link,
    });
    expect(refused.requests[0]?.body).toEqual({
      executionId: EXECUTION,
      path: '/tasks?s0.tasks.tab=mine',
      placement: 'new',
    });
  });

  test('link refuses anything but a Quewd app link', () => {
    const { macro } = quewdAnswering({ status: 'no_client' });

    for (const url of [
      'https://evil.example.com/app/md/x',
      'https://quewd.com.evil.example.com/app/md/x',
      'http://quewd.com/app/md/x',
      'https://quewd.com/blog',
      'https://quewd.com/app/md/x#token',
      'javascript:alert(1)',
      '/app/md/x',
    ]) {
      expect(() => macro.ui.link(url), url).toThrow('Not a Quewd app link');
    }
    expect(macro.ui.link('https://www.quewd.com/app/channels/c').path).toBe(
      '/channels/c',
    );
  });
});
