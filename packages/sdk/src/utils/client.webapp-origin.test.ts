import { describe, expect, it } from 'vitest';
import { CallRecord } from '../entities/calls/call-record';
import { Quewd } from '../macro';

// Regression: prod entity links (notably a recording/video review link) must
// open Quewd V2 (quewd.com), not the retired macro.com domain. A stale
// WEB_APP_URLS.prod sent every ChatGPT MCP link to the old site.
describe('prod web app origin', () => {
  it('builds prod video/call links on quewd.com, not macro.com', () => {
    const q = new Quewd({ token: 'dummy', env: 'prod' });
    expect(q.webAppUrl).toBe('https://quewd.com');
    const url = CallRecord.byId(q, 'call-123').webUrl();
    expect(url).toBe('https://quewd.com/app/call/call-123');
    expect(url).not.toContain('macro.com');
  });
});
