import { describe, expect, it, vi } from 'vitest';
import { loadReport, noteFailedLoad } from './loadReport';

const respond = (status: number, type: string) =>
  ({ status, headers: new Headers({ 'content-type': type }) }) as Response;

describe('loadReport', () => {
  it('names the failed file with what the browser keeps and the server answers', async () => {
    const file = 'https://quewd.com/app/agents-view-B1u2Xk9a.js';
    noteFailedLoad(
      new TypeError(`Failed to fetch dynamically imported module: ${file}`)
    );
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.cache === 'only-if-cached'
        ? respond(200, 'text/html; charset=utf-8')
        : respond(200, 'text/javascript; charset=utf-8')
    ) as unknown as typeof fetch;
    const report = await loadReport(new Error('boom'), fetchImpl);
    expect(report).toContain('Build: ');
    expect(report).toContain('Browser: ');
    expect(report).toContain(`Failed file: ${file}`);
    expect(report).toContain('kept copy: 200 text/html; charset=utf-8');
    expect(report).toContain('server now: 200 text/javascript; charset=utf-8');
  });

  it('never rejects when the probes fail', async () => {
    noteFailedLoad(
      new TypeError(
        'Failed to fetch dynamically imported module: https://quewd.com/app/x-Ab12Cd34.js'
      )
    );
    const offline = vi.fn(async () => {
      throw new TypeError('Load failed');
    }) as unknown as typeof fetch;
    await expect(loadReport('weird', offline)).resolves.toContain(
      'kept copy: no answer'
    );
  });
});
