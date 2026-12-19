import { createHash, randomInt, randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

// The Apple/Google app-review account: sign-in code, account, sample content.
// The code lives only in ~/.config/quewd/reviewer.env (chmod 600). It is never
// printed, never in git. See services/authentication_service/src/service/reviewer_login.rs.
//
//   init   --email <addr>     write reviewer.env (random code) if absent; print the email + HASH only
//   create --origin <url>     sign in with the fixed code (creates the account on first use)
//   seed   --origin <url>     add the demo folders, files and one Quips post; records ids
//   undo   --origin <url>     remove exactly what `seed` recorded
//   delete-account --origin   remove the whole reviewer account (self-delete)
//   --dry-run                 print the requests, send nothing

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    origin: { type: 'string' },
    email: { type: 'string' },
    'dry-run': { type: 'boolean' },
    'env-file': { type: 'string' },
    'manifest-file': { type: 'string' },
  },
});
const cmd = positionals[0];
const dry = values['dry-run'] ?? false;
const confDir = join(homedir(), '.config', 'quewd');
const envFile = values['env-file'] ?? join(confDir, 'reviewer.env');
const manifestFile =
  values['manifest-file'] ?? join(confDir, 'reviewer-seed.json');

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

function readEnv(): { email: string; code: string } {
  if (!existsSync(envFile)) throw new Error(`${envFile} is missing; run init`);
  const kv: Record<string, string> = {};
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m) kv[m[1]] = m[2];
  }
  if (!kv.REVIEWER_LOGIN_EMAIL || !kv.REVIEWER_LOGIN_CODE)
    throw new Error(`${envFile} needs REVIEWER_LOGIN_EMAIL and REVIEWER_LOGIN_CODE`);
  return { email: kv.REVIEWER_LOGIN_EMAIL.toLowerCase(), code: kv.REVIEWER_LOGIN_CODE };
}

if (cmd === 'init') {
  const email = values.email?.toLowerCase();
  if (existsSync(envFile)) {
    const { email: have, code } = readEnv();
    console.log(`kept existing ${envFile}`);
    console.log(`REVIEWER_LOGIN_EMAIL=${have}`);
    console.log(`REVIEWER_LOGIN_CODE_HASH=${sha256(code)}`);
  } else {
    if (!email) throw new Error('init needs --email');
    // 6 digits: the sign-in screen's code boxes take exactly six digits.
    // The per-email code rate limit (5/min, 100/day) bounds guessing.
    const code = String(randomInt(100000, 1000000));
    mkdirSync(dirname(envFile), { recursive: true });
    writeFileSync(
      envFile,
      `REVIEWER_LOGIN_EMAIL=${email}\nREVIEWER_LOGIN_CODE=${code}\n`,
      { mode: 0o600 }
    );
    chmodSync(envFile, 0o600);
    console.log(`wrote ${envFile} (chmod 600)`);
    console.log(`REVIEWER_LOGIN_EMAIL=${email}`);
    console.log(`REVIEWER_LOGIN_CODE_HASH=${sha256(code)}`);
  }
  process.exit(0);
}

if (!['create', 'seed', 'seed-more', 'onboard', 'undo', 'delete-account'].includes(cmd ?? '') || !values.origin) {
  console.log(
    'Usage: bun reviewer-account.ts <init --email a@b | create|seed|onboard|undo|delete-account --origin https://host> [--dry-run]'
  );
  process.exit(1);
}
const origin = new URL(values.origin);
const { email, code } = readEnv();
let token: string | undefined;

async function send<T = any>(method: string, path: string, body?: unknown, raw?: BodyInit, headers: Record<string, string> = {}): Promise<T> {
  if (dry) {
    console.log(`[dry-run] ${method} ${path.replace(encodeURIComponent(code), '<code>')}${body ? ' ' + JSON.stringify(body) : ''}`);
    return {} as T;
  }
  const res = await fetch(new URL(path, origin), {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

async function signIn() {
  // Starts the sign-in (creates the account on first use; sends no email for the reviewer).
  await send('POST', '/auth/login/passwordless', {
    email,
    redirect_uri: `${origin.origin}/app`,
  });
  // The fixed code stands in for the emailed one.
  const tokens = await send<{ access_token: string }>(
    'GET',
    `/auth/oauth/passwordless/${encodeURIComponent(code)}?email=${encodeURIComponent(email)}&disable_redirect=true`
  );
  if (!dry) {
    if (!tokens.access_token) throw new Error('sign-in returned no token');
    token = tokens.access_token;
  }
}

type Manifest = { projects: string[]; documents: string[]; quips: string[] };
const loadManifest = (): Manifest =>
  existsSync(manifestFile)
    ? JSON.parse(readFileSync(manifestFile, 'utf8'))
    : { projects: [], documents: [], quips: [] };
const saveManifest = (m: Manifest) => {
  if (dry) return;
  mkdirSync(dirname(manifestFile), { recursive: true });
  writeFileSync(manifestFile, JSON.stringify(m, null, 2), { mode: 0o600 });
};

const DEMO = {
  folders: ['Welcome', 'Sample Projects'],
  docs: [
    { folder: 'Welcome', name: 'Welcome to Quewd', text: '# Welcome to Quewd\n\nThis is a demo workspace for app review. Create folders, notes and tasks from the + button.\n' },
    { folder: 'Welcome', name: 'Getting started', text: '# Getting started\n\n- Open Assets to see your files\n- Open Quips to see the community feed\n- Open Chat to message the team\n' },
    { folder: 'Sample Projects', name: 'Launch checklist', text: '# Launch checklist\n\n- [ ] Script\n- [ ] Record\n- [ ] Edit\n- [ ] Review\n' },
  ],
  quip: 'Hello from the Quewd review account. Testing Quips.',
};

/** The reviewer lands in the app, not the onboarding flow. Safe to repeat. */
async function markOnboardingDone() {
  await send('POST', '/cognition/onboarding/complete', { skipped: true });
  console.log('onboarding marked done');
}

async function seed() {
  const m = loadManifest();
  if (m.projects.length || m.documents.length || m.quips.length)
    throw new Error(`already seeded (${manifestFile}); run undo first`);
  const folderIds: Record<string, string> = {};
  for (const name of DEMO.folders) {
    const r = await send<any>('POST', '/dss/projects', { name, projectParentId: null });
    const id = r.id ?? r.projectId ?? r.data?.id ?? r.data?.projectId;
    if (!dry && !id) throw new Error(`no id for project ${name}: ${JSON.stringify(r).slice(0, 200)}`);
    folderIds[name] = id ?? randomUUID();
    m.projects.push(folderIds[name]);
    saveManifest(m);
  }
  for (const d of DEMO.docs) {
    const bytes = Buffer.from(d.text);
    const r = await send<any>('POST', '/dss/documents', {
      sha: sha256(d.text),
      documentName: d.name,
      fileType: 'md',
      mimeType: 'text/markdown',
      projectId: folderIds[d.folder],
    });
    const meta = r.data?.documentMetadata ?? r.documentMetadata;
    const id = meta?.documentId;
    const url: string | undefined = r.data?.presignedUrl ?? r.presignedUrl;
    if (!dry) {
      if (!id || !url) throw new Error(`create_document gave no id/url for ${d.name}`);
      m.documents.push(id);
      saveManifest(m);
      const put = await fetch(url, { method: 'PUT', body: bytes, headers: { 'Content-Type': 'text/markdown', 'x-amz-checksum-sha256': createHash('sha256').update(bytes).digest('base64') } });
      if (!put.ok) throw new Error(`upload of ${d.name} -> ${put.status}`);
    } else console.log(`[dry-run] PUT <presigned> ${bytes.length} bytes (${d.name})`);
  }
  const q = await send<any>('POST', '/dss/quips', { body: DEMO.quip, media: [] });
  if (!dry) {
    if (!q.id) throw new Error('quip post returned no id');
    m.quips.push(q.id);
    saveManifest(m);
  }
  await markOnboardingDone();
  console.log(`seeded: ${m.projects.length} folders, ${m.documents.length} files, ${m.quips.length} quip`);
}

const MORE = {
  docs: [
    { folder: 'Sample Projects', name: 'UGC ad script - spring offer', text: '# UGC ad script - spring offer\n\n**Hook:** "I stopped scrolling for this."\n\n1. Problem: slow editing turnarounds\n2. Demo: one prompt, finished cut\n3. Call to action: try it today\n' },
    { folder: 'Sample Projects', name: 'Client brief - Northwind Coffee', text: '# Client brief - Northwind Coffee\n\n- Goal: 3 short vertical videos\n- Tone: warm, local, upbeat\n- Delivery: Friday\n- Assets: logo, product photos\n' },
    { folder: 'Welcome', name: 'Weekly plan', text: '# Weekly plan\n\n- Monday: scripts\n- Tuesday: record\n- Wednesday: edit\n- Thursday: review\n- Friday: deliver\n' },
  ],
  quips: [
    'Just shipped a 30 second ad from a single prompt. Review time went from two days to two minutes.',
    'Tip: keep your first hook under three seconds. Say the benefit, then show it.',
  ],
};

/** Adds more sample files and quips to the folders `seed` made; `undo` removes them too. */
async function seedMore() {
  const m = loadManifest();
  const list = await send<any>('GET', '/dss/projects');
  const projects: any[] = list.data ?? list.projects ?? [];
  const byName = (n: string) => projects.find((p) => p.name === n && m.projects.includes(p.id))?.id;
  for (const d of MORE.docs) {
    const projectId = dry ? randomUUID() : byName(d.folder);
    if (!projectId) throw new Error(`folder ${d.folder} not found; run seed first`);
    const bytes = Buffer.from(d.text);
    const r = await send<any>('POST', '/dss/documents', {
      sha: sha256(d.text), documentName: d.name, fileType: 'md', mimeType: 'text/markdown', projectId,
    });
    const meta = r.data?.documentMetadata ?? r.documentMetadata;
    const id = meta?.documentId;
    const url: string | undefined = r.data?.presignedUrl ?? r.presignedUrl;
    if (dry) { console.log(`[dry-run] create + PUT ${d.name}`); continue; }
    if (!id || !url) throw new Error(`create_document gave no id/url for ${d.name}`);
    m.documents.push(id);
    saveManifest(m);
    const put = await fetch(url, { method: 'PUT', body: bytes, headers: { 'Content-Type': 'text/markdown', 'x-amz-checksum-sha256': createHash('sha256').update(bytes).digest('base64') } });
    if (!put.ok) throw new Error(`upload of ${d.name} -> ${put.status}`);
  }
  for (const body of MORE.quips) {
    const q = await send<any>('POST', '/dss/quips', { body, media: [] });
    if (!dry) {
      if (!q.id) throw new Error('quip post returned no id');
      m.quips.push(q.id);
      saveManifest(m);
    }
  }
  console.log(`added: ${MORE.docs.length} files, ${MORE.quips.length} quips`);
}

async function undo() {
  const m = loadManifest();
  for (const id of m.quips) await send('DELETE', `/dss/quips/${id}`);
  for (const id of m.documents) {
    await send('DELETE', `/dss/documents/${id}`);
    await send('DELETE', `/dss/documents/${id}/permanent`);
  }
  for (const id of m.projects.slice().reverse()) {
    await send('DELETE', `/dss/projects/${id}`);
    await send('DELETE', `/dss/projects/${id}/permanent`);
  }
  saveManifest({ projects: [], documents: [], quips: [] });
  console.log(`removed: ${m.quips.length} quip, ${m.documents.length} files, ${m.projects.length} folders`);
}

await signIn();
if (cmd === 'create') console.log(dry ? 'dry-run: sign-in sequence shown' : 'reviewer account signed in (account exists)');
if (cmd === 'seed') await seed();
if (cmd === 'seed-more') await seedMore();
if (cmd === 'onboard') await markOnboardingDone();
if (cmd === 'undo') await undo();
if (cmd === 'delete-account') {
  await send('DELETE', '/auth/user/me');
  saveManifest({ projects: [], documents: [], quips: [] });
  console.log('reviewer account deleted');
}
