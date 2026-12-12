// list_recordings: the call recordings you can see.
type Input = { kind?: 'QAPTURE' | 'QONNECT'; search?: string; cursor?: string };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const search = input.search?.trim();
  const calls = [];
  if (search) {
    for await (const call of macro.calls.search(search, { maxItems: 50 })) calls.push(call);
  } else {
    for await (const item of macro.workspace.list({ includeTypes: ['call'], maxItems: 50 })) {
      if (item.type === 'call') calls.push(item.entity);
    }
  }
  const recordings = [];
  for (const call of calls) {
    recordings.push({
      id: call.id,
      name: (await call.name()) ?? (await call.channelName()) ?? null,
      startedAt: await call.startedAt(),
      durationMs: (await call.durationMs()) ?? null,
      url: call.webUrl(),
    });
  }
  return { data: { recordings, nextCursor: null } };
}
