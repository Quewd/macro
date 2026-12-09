// @vitest-environment node
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reviewMiddleware } from './review-endpoint';
import type { ReviewCommentInput } from './types';

const PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const INPUT: ReviewCommentInput = {
  text: 'make this button bigger',
  route: '/app/inbox?tab=all',
  url: 'http://localhost:3009/app/inbox?tab=all',
  pageTitle: 'Inbox',
  selector: 'main > div.panel:nth-of-type(2) > button#save',
  testId: 'save-button',
  ariaLabel: 'Save',
  elementText: 'Save',
  elementTag: 'button',
  bbox: { x: 10, y: 20, width: 80, height: 32 },
  viewport: { width: 1440, height: 900, devicePixelRatio: 2 },
  theme: 'dark',
  createdAt: '2026-12-09T12:00:00.000Z',
  png: PIXEL_PNG,
};

let dir: string;
let server: Server;
let base: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'review-'));
  const mw = reviewMiddleware(dir);
  server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end('next');
    })
  );
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { token } = await (await fetch(`${base}/__review/token`)).json();
  JSON_HEADERS = {
    'content-type': 'application/json',
    'x-review-token': token,
  };
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  rmSync(dir, { recursive: true, force: true });
});

let JSON_HEADERS: Record<string, string> = {};

const post = (body: unknown) =>
  fetch(`${base}/__review/comment`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });

describe('review endpoint', () => {
  it('saved comment lands in comments.jsonl with selector, route and a real png', async () => {
    const res = await post(INPUT);
    expect(res.status).toBe(200);

    const lines = readFileSync(join(dir, 'comments.jsonl'), 'utf8')
      .trim()
      .split('\n');
    expect(lines).toHaveLength(1);
    const saved = JSON.parse(lines[0] as string);
    expect(saved.selector).toBe(INPUT.selector);
    expect(saved.route).toBe(INPUT.route);
    expect(saved.text).toBe(INPUT.text);
    expect(saved.png).toBeUndefined();
    expect(saved.screenshot).toBe(`shots/${saved.id}.png`);
    const png = readFileSync(join(dir, saved.screenshot));
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });

  it('rejects a comment without a selector and writes nothing', async () => {
    const res = await post({ ...INPUT, selector: '' });
    expect(res.status).toBe(400);
    expect(existsSync(join(dir, 'comments.jsonl'))).toBe(false);
  });

  it('rejects a non-png screenshot', async () => {
    const res = await post({ ...INPUT, png: 'data:text/html;base64,AAAA' });
    expect(res.status).toBe(400);
  });

  it('edits and deletes a comment, removing its png', async () => {
    const saved = await (await post(INPUT)).json();
    const put = await fetch(`${base}/__review/comment/${saved.id}`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ text: 'changed' }),
    });
    expect((await put.json()).text).toBe('changed');
    const list = await (await fetch(`${base}/__review/comments`)).json();
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe('changed');

    const del = await fetch(`${base}/__review/comment/${saved.id}`, {
      method: 'DELETE',
      headers: JSON_HEADERS,
    });
    expect(del.status).toBe(200);
    expect(readFileSync(join(dir, 'comments.jsonl'), 'utf8')).toBe('');
    expect(existsSync(join(dir, saved.screenshot))).toBe(false);
  });

  it('refuses cross-origin and non-json writes', async () => {
    const cross = await fetch(`${base}/__review/comment`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, origin: 'http://evil.example' },
      body: JSON.stringify(INPUT),
    });
    expect(cross.status).toBe(403);
    const plain = await fetch(`${base}/__review/comment`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify(INPUT),
    });
    expect(plain.status).toBe(403);
    expect(existsSync(join(dir, 'comments.jsonl'))).toBe(false);
  });

  it('survives a damaged line and keeps the other comments', async () => {
    await post(INPUT);
    appendFileSync(join(dir, 'comments.jsonl'), '{not json\n');
    await post({ ...INPUT, text: 'second' });
    const list = await (await fetch(`${base}/__review/comments`)).json();
    expect(list.map((c: { text: string }) => c.text)).toEqual([
      INPUT.text,
      'second',
    ]);
  });

  it('refuses a non-loopback Host header', async () => {
    const res = await new Promise<number>((resolve, reject) => {
      const port = (server.address() as AddressInfo).port;
      const r = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path: '/__review/comments',
          headers: { host: 'lan-box.local' },
        },
        (resp) => resolve(resp.statusCode ?? 0)
      );
      r.on('error', reject);
      r.end();
    });
    expect(res).toBe(403);
  });

  it('refuses writes without the per-boot token', async () => {
    const res = await fetch(`${base}/__review/comment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(INPUT),
    });
    expect(res.status).toBe(403);
    expect(existsSync(join(dir, 'comments.jsonl'))).toBe(false);
  });

  it('new comments start open and can be resolved and reopened', async () => {
    const saved = await (await post(INPUT)).json();
    expect(saved.status).toBe('open');
    const put = await fetch(`${base}/__review/comment/${saved.id}`, {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ status: 'resolved' }),
    });
    expect((await put.json()).status).toBe('resolved');
    const list = await (await fetch(`${base}/__review/comments`)).json();
    expect(list[0].status).toBe('resolved');
  });

  it('delete archives the comment and its png instead of destroying them', async () => {
    const saved = await (await post(INPUT)).json();
    await fetch(`${base}/__review/comment/${saved.id}`, {
      method: 'DELETE',
      headers: JSON_HEADERS,
    });
    const archived = readFileSync(join(dir, 'comments.deleted.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(archived).toHaveLength(1);
    expect(archived[0].id).toBe(saved.id);
    expect(existsSync(join(dir, 'shots', 'deleted', `${saved.id}.png`))).toBe(
      true
    );
    expect(existsSync(join(dir, saved.screenshot))).toBe(false);
  });

  it('refuses path-traversal ids', async () => {
    const res = await fetch(`${base}/__review/comment/..%2F..%2Fetc`, {
      method: 'DELETE',
      headers: JSON_HEADERS,
    });
    expect(res.status).toBe(400);
  });
});
