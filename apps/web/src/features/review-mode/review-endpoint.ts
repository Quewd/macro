import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  REVIEW_COMMENT_PATH,
  REVIEW_COMMENTS_PATH,
  REVIEW_TOKEN_HEADER,
  REVIEW_TOKEN_PATH,
  type ReviewComment,
  type ReviewCommentInput,
} from './types';

/**
 * Dev-only storage for review-mode comments. Node code: used by the vite dev
 * server (`vite.base.ts`, serve + VITE_LOCAL_STACK only), never bundled into
 * the app. Comments go to `<dir>/comments.jsonl`, screenshots to `<dir>/shots/`.
 */

export const DEFAULT_REVIEW_DIR = join(
  homedir(),
  'QUEWD/08_DOCS/macro-to-quewd/review'
);

const MAX_BODY_BYTES = 25 * 1024 * 1024;
const PNG_DATA_URL = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
const ID_PATTERN = /^[0-9a-f-]{36}$/;

type Paths = { jsonl: string; shots: string };

function paths(dir: string): Paths {
  return { jsonl: join(dir, 'comments.jsonl'), shots: join(dir, 'shots') };
}

export function readComments(dir: string): ReviewComment[] {
  const { jsonl } = paths(dir);
  if (!existsSync(jsonl)) return [];
  const out: ReviewComment[] = [];
  for (const line of readFileSync(jsonl, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      out.push(JSON.parse(line) as ReviewComment);
    } catch {
      // One damaged line must not take every other comment down with it.
    }
  }
  return out;
}

function writeAll(dir: string, comments: ReviewComment[]) {
  const body = comments.map((c) => JSON.stringify(c)).join('\n');
  const { jsonl } = paths(dir);
  // Write beside the target and rename: a crash never leaves a half file.
  const tmp = `${jsonl}.${process.pid}.tmp`;
  writeFileSync(tmp, comments.length ? `${body}\n` : '');
  renameSync(tmp, jsonl);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Returns an error message, or null when the input has the fields workers rely on. */
export function validateInput(input: unknown): string | null {
  if (typeof input !== 'object' || input === null)
    return 'body must be an object';
  const o = input as Record<string, unknown>;
  for (const key of ['text', 'route', 'selector'] as const) {
    if (!isNonEmptyString(o[key])) return `${key} is required`;
  }
  if (
    o.png != null &&
    (typeof o.png !== 'string' || !PNG_DATA_URL.test(o.png))
  ) {
    return 'png must be a base64 PNG data URL';
  }
  return null;
}

/** Stores one comment (and its PNG) and returns the saved record. */
export function addComment(
  dir: string,
  input: ReviewCommentInput
): ReviewComment {
  const { shots, jsonl } = paths(dir);
  mkdirSync(shots, { recursive: true });
  const id = randomUUID();
  const { png } = input;
  let screenshot: string | null = null;
  let screenshotPath: string | null = null;
  const match = png ? PNG_DATA_URL.exec(png) : null;
  if (match?.[1]) {
    screenshot = `shots/${id}.png`;
    screenshotPath = join(dir, screenshot);
    writeFileSync(screenshotPath, Buffer.from(match[1], 'base64'));
  }
  const comment: ReviewComment = {
    id,
    text: input.text.trim(),
    route: input.route,
    url: input.url,
    pageTitle: input.pageTitle,
    selector: input.selector,
    testId: input.testId,
    ariaLabel: input.ariaLabel,
    elementText: input.elementText,
    elementTag: input.elementTag,
    bbox: input.bbox,
    viewport: input.viewport,
    theme: input.theme,
    createdAt: input.createdAt,
    status: 'open',
    screenshot,
    screenshotPath,
  };
  appendFileSync(jsonl, `${JSON.stringify(comment)}\n`);
  return comment;
}

export function updateComment(
  dir: string,
  id: string,
  patch: { text?: string; status?: 'open' | 'resolved' }
): ReviewComment | null {
  const all = readComments(dir);
  const found = all.find((c) => c.id === id);
  if (!found) return null;
  if (patch.text !== undefined) found.text = patch.text;
  if (patch.status !== undefined) found.status = patch.status;
  writeAll(dir, all);
  return found;
}

/** Removes a comment from the live file but keeps it (and its PNG) in the archive. */
export function deleteComment(dir: string, id: string): boolean {
  const all = readComments(dir);
  const found = all.find((c) => c.id === id);
  if (!found) return false;
  const deletedShots = join(dir, 'shots', 'deleted');
  mkdirSync(deletedShots, { recursive: true });
  const png = join(dir, 'shots', `${id}.png`);
  if (existsSync(png)) renameSync(png, join(deletedShots, `${id}.png`));
  appendFileSync(
    join(dir, 'comments.deleted.jsonl'),
    `${JSON.stringify({ ...found, deletedAt: new Date().toISOString() })}\n`
  );
  writeAll(
    dir,
    all.filter((c) => c.id !== id)
  );
  return true;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new Error('body too large');
    chunks.push(buf);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

/** Connect-style middleware serving `/__review/*`. Calls `next` for other paths. */
export function reviewMiddleware(
  dir: string = process.env.REVIEW_MODE_DIR ?? DEFAULT_REVIEW_DIR
) {
  /** One random token per dev-server boot; writes must present it. */
  const token = randomUUID();
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ) => {
    const pathname = (req.url ?? '').split('?')[0] ?? '';
    const isToken = pathname === REVIEW_TOKEN_PATH;
    const isList = pathname === REVIEW_COMMENTS_PATH;
    const isOne = pathname.startsWith(`${REVIEW_COMMENT_PATH}/`);
    const isAdd = pathname === REVIEW_COMMENT_PATH;
    if (!isToken && !isList && !isOne && !isAdd) return next();
    // The dev server listens on the LAN with CORS open and any web page can fire
    // requests at localhost: only loopback Hosts, a same-host Origin (when sent)
    // and, for writes, a JSON content type (forces a preflight) get through.
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    const origin = req.headers.origin;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(host);
    const sameOrigin =
      origin === undefined || new URL(origin).host === req.headers.host;
    const isJson = (req.headers['content-type'] ?? '').startsWith(
      'application/json'
    );
    const writeNeedsJson =
      (req.method === 'POST' || req.method === 'PUT') && !isJson;
    const isWrite = req.method !== 'GET';
    const badToken = isWrite && req.headers[REVIEW_TOKEN_HEADER] !== token;
    if (!loopback || !sameOrigin || writeNeedsJson || badToken) {
      return send(res, 403, { error: 'forbidden' });
    }
    try {
      if (isToken && req.method === 'GET') return send(res, 200, { token });
      if (isList && req.method === 'GET') {
        return send(res, 200, readComments(dir));
      }
      if (isAdd && req.method === 'POST') {
        const body = await readBody(req);
        const error = validateInput(body);
        if (error) return send(res, 400, { error });
        return send(res, 200, addComment(dir, body as ReviewCommentInput));
      }
      if (isOne) {
        const id = pathname.slice(REVIEW_COMMENT_PATH.length + 1);
        if (!ID_PATTERN.test(id)) return send(res, 400, { error: 'bad id' });
        if (req.method === 'DELETE') {
          return deleteComment(dir, id)
            ? send(res, 200, { ok: true })
            : send(res, 404, { error: 'not found' });
        }
        if (req.method === 'PUT') {
          const body = (await readBody(req)) as {
            text?: unknown;
            status?: unknown;
          };
          const hasText = body.text !== undefined;
          if (hasText && !isNonEmptyString(body.text)) {
            return send(res, 400, { error: 'text must be non-empty' });
          }
          if (
            body.status !== undefined &&
            body.status !== 'open' &&
            body.status !== 'resolved'
          ) {
            return send(res, 400, { error: 'bad status' });
          }
          if (!hasText && body.status === undefined) {
            return send(res, 400, { error: 'nothing to update' });
          }
          const updated = updateComment(dir, id, {
            text: hasText ? (body.text as string) : undefined,
            status: body.status as 'open' | 'resolved' | undefined,
          });
          return updated
            ? send(res, 200, updated)
            : send(res, 404, { error: 'not found' });
        }
      }
      return send(res, 405, { error: 'method not allowed' });
    } catch (error) {
      return send(res, 500, { error: String(error) });
    }
  };
}
