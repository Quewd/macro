// Runs the connector programs against a fake SDK, as a call would assemble
// them (shared prelude, arguments in the input slot). Run by the ignored Rust
// test `programs_behave_against_a_fake_sdk`:
//   deno test --no-check --allow-read --allow-write <this file>

const here = new URL('.', import.meta.url);
const prelude = await Deno.readTextFile(new URL('shared.ts', here));

type Fake = Record<string, unknown>;

async function run(tool: string, input: unknown, macro: Fake): Promise<unknown> {
  const program = await Deno.readTextFile(new URL(`${tool}.ts`, here));
  const source = `${prelude}\n${program.replace('{} as Input', `(${JSON.stringify(input)}) as Input`)}`;
  const path = await Deno.makeTempFile({ suffix: '.ts' });
  await Deno.writeTextFile(path, source);
  const module = await import(`file://${path}`);
  const result = await module.main({ macro });
  return (result as { data: unknown }).data;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function rejects(work: Promise<unknown>, pattern: RegExp) {
  try {
    await work;
  } catch (error) {
    assert(pattern.test(String(error)), `wrong error: ${error}`);
    return;
  }
  throw new Error('expected a rejection');
}

const ME = 'me';
const TEAMMATE = 'teammate';
const CLIENT = 'client';

function commentWorld(sharing: Fake, grants: string[]) {
  const posted: string[] = [];
  const moved: string[] = [];
  const task = {
    id: 't1',
    webUrl: () => 'https://v2/t1',
    setStatus: async (stage: string) => {
      moved.push(stage);
    },
    sharePermissions: async () => ({ id: 's', owner: ME, ...sharing }),
    access: { direct: async () => grants.map((id) => ({ user: { id }, accessLevel: 'view' })) },
    comment: async (body: string) => {
      posted.push(body);
      return { id: 'c1' };
    },
  };
  const macro = {
    tasks: { byId: () => task },
    users: { me: async () => ({ id: ME }), teammates: async () => [{ id: TEAMMATE }] },
  };
  return { macro, posted, moved };
}

Deno.test('an INTERNAL comment is never posted where someone outside the team can read it', async () => {
  const cases: [Fake, string[], RegExp][] = [
    [{ linkShare: 'PUBLIC' }, [], /public link/],
    [{ channelSharePermissions: [{ channel_id: 'ch', access_level: 'view' }] }, [], /channel/],
    [{}, [TEAMMATE, CLIENT], /outside your team/],
    [{ owner: CLIENT }, [], /outside your team/],
  ];
  for (const [sharing, grants, why] of cases) {
    const world = commentWorld(sharing, grants);
    await rejects(run('add_task_comment', { taskId: 't1', body: 'margin is 12%', visibility: 'INTERNAL' }, world.macro), why);
    assert(world.posted.length === 0, `posted despite ${why}`);
  }
});

Deno.test('an INTERNAL status note on a task outsiders can open changes nothing', async () => {
  const world = commentWorld({ linkShare: 'PUBLIC' }, [CLIENT]);
  await rejects(
    run('update_task_status', { taskId: 't1', stageId: 'completed', note: 'margin is 12%', visibility: 'INTERNAL' }, world.macro),
    /no internal-only comments/,
  );
  assert(world.posted.length === 0 && world.moved.length === 0, `wrote ${world.posted} ${world.moved}`);
  const team = commentWorld({}, [TEAMMATE]);
  await run('update_task_status', { taskId: 't1', stageId: 'completed', note: 'done', visibility: 'INTERNAL' }, team.macro);
  assert(team.posted.length === 1 && team.moved[0] === 'completed', 'team-only INTERNAL note not posted');
  const open = commentWorld({ linkShare: 'PUBLIC' }, []);
  await run('update_task_status', { taskId: 't1', stageId: 'in_review', note: 'v2 is up' }, open.macro);
  assert(open.posted.length === 1, 'a note without visibility was not posted');
});

Deno.test('an INTERNAL comment on a team-only task is posted; CLIENT posts anywhere', async () => {
  const team = commentWorld({ linkShare: 'TEAM' }, [TEAMMATE]);
  await run('add_task_comment', { taskId: 't1', body: 'ok', visibility: 'INTERNAL' }, team.macro);
  assert(team.posted.length === 1, 'team-only INTERNAL comment not posted');
  const open = commentWorld({ linkShare: 'PUBLIC' }, [CLIENT]);
  await run('add_task_comment', { taskId: 't1', body: 'v2 is up', visibility: 'CLIENT' }, open.macro);
  assert(open.posted.length === 1, 'CLIENT comment not posted');
});

Deno.test('get_task reads stage, deadline and assignees from the task, never a task listing', async () => {
  const task = {
    id: 't1',
    name: async () => 'Cut v2',
    content: async () => 'Brief',
    priority: async () => 'high',
    properties: async () => [
      { definition: { id: '00000001-0000-0000-0000-000000000002' }, value: { type: 'SelectOption', value: ['00000001-0000-0000-0002-000000000003'] } },
      { definition: { id: '00000001-0000-0000-0000-000000000004' }, value: { type: 'Date', value: '2026-12-20T17:00:00Z' } },
      { definition: { id: '00000001-0000-0000-0000-000000000001' }, value: { type: 'EntityReference', value: [{ entity_id: 'u1', entity_type: 'USER' }] } },
    ],
    webUrl: () => 'https://v2/t1',
  };
  const macro = {
    tasks: {
      byId: () => task,
      list: () => {
        throw new Error('listed tasks');
      },
    },
  };
  const data = (await run('get_task', { taskId: 't1' }, macro)) as Record<string, unknown>;
  assert(data.stageId === 'in_review', `stage ${data.stageId}`);
  assert(data.deadline === '2026-12-20T17:00:00Z', `deadline ${data.deadline}`);
  assert(JSON.stringify(data.assigneeIds) === '["u1"]', `assignees ${data.assigneeIds}`);
});

function row(id: string, status?: string, dueDate?: string) {
  return { task: { id, webUrl: () => `https://v2/${id}` }, name: id, status, dueDate, assignees: [] };
}

Deno.test('the queue with DELIVERED lists finished work, and history ignores filters', async () => {
  const rows = [row('open', 'in_progress'), row('done', 'completed'), row('dropped', 'canceled')];
  const macro = { tasks: { list: async () => rows } };
  const delivered = (await run('list_quew_items', { view: 'queue', filter: 'DELIVERED', limit: 20 }, macro)) as { items: { id: string }[] };
  assert(JSON.stringify(delivered.items.map((i) => i.id)) === '["done"]', `delivered ${JSON.stringify(delivered.items)}`);
  const history = (await run('list_quew_items', { view: 'history', filter: 'INCOMPLETE', limit: 20 }, macro)) as { items: { id: string }[] };
  assert(JSON.stringify(history.items.map((i) => i.id)) === '["done","dropped"]', `history ${JSON.stringify(history.items)}`);
});

Deno.test('a full task page is reported as truncated', async () => {
  const rows = Array.from({ length: 500 }, (_, n) => row(`t${n}`, 'not_started'));
  const quew = (await run('get_quew', {}, { tasks: { list: async () => rows } })) as { truncated: boolean; open: number };
  assert(quew.truncated && quew.open === 500, `get_quew ${JSON.stringify(quew).slice(0, 200)}`);
  const few = (await run('list_tasks', {}, { tasks: { list: async () => rows.slice(0, 3) } })) as { truncated: boolean };
  assert(!few.truncated, 'three tasks reported truncated');
});

Deno.test('create_task reports a created task instead of failing, so a retry never duplicates it', async () => {
  let created = 0;
  const macro = {
    projects: { byId: (id: string) => ({ id }) },
    tasks: {
      create: async () => {
        created++;
        return {
          id: 'new',
          webUrl: () => 'https://v2/new',
          setStatus: async () => {
            throw new Error('status service down');
          },
        };
      },
    },
  };
  const data = (await run('create_task', { projectId: 'p', title: 'Cut', stageId: 'in_progress' }, macro)) as Record<string, string>;
  assert(created === 1 && data.id === 'new', 'task not reported');
  assert(/Do not create it again/.test(data.warning), `warning ${data.warning}`);
});

Deno.test('update_task reports what changed beside what failed', async () => {
  const task = {
    id: 't1',
    rename: async () => {},
    setStatus: async () => {
      throw new Error('locked');
    },
    webUrl: () => 'https://v2/t1',
  };
  const data = (await run('update_task', { taskId: 't1', title: 'New', stageId: 'completed' }, { tasks: { byId: () => task } })) as {
    changed: string[];
    failed: { field: string }[];
  };
  assert(JSON.stringify(data.changed) === '["title"]', `changed ${data.changed}`);
  assert(data.failed[0]?.field === 'stageId', `failed ${JSON.stringify(data.failed)}`);
});

Deno.test('per-item reads run concurrently, at most eight at a time', async () => {
  let inFlight = 0;
  let peak = 0;
  const read = <T>(value: T) => async () => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    return value;
  };
  const companies = Array.from({ length: 20 }, (_, n) => ({ id: `c${n}`, name: read(`Brand ${n}`), hidden: read(false) }));
  const macro = {
    crm: {
      searchCompanies: async function* () {
        yield* companies;
      },
    },
  };
  const data = (await run('list_brands', {}, macro)) as { brands: unknown[] };
  assert(data.brands.length === 20, 'brands missing');
  assert(peak > 2 && peak <= 16, `peak ${peak}`);
});
