// list_recordings: the call recordings you can see.
type Input = { kind?: 'QAPTURE' | 'QONNECT'; search?: string; cursor?: string };

const RECORDING_PAGE = 50;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const search = input.search?.trim();
  const calls = search
    ? await collect(macro.calls.search(search, { maxItems: RECORDING_PAGE }))
    : (await collect(macro.workspace.list({ includeTypes: ['call'], maxItems: RECORDING_PAGE }))).flatMap((item) =>
        item.type === 'call' ? [item.entity] : [],
      );
  const recordings = await mapLimit(calls, async (call) => {
    const [name, channelName, startedAt, durationMs] = await Promise.all([
      call.name(),
      call.channelName(),
      call.startedAt(),
      call.durationMs(),
    ]);
    return { id: call.id, name: name ?? channelName ?? null, startedAt, durationMs: durationMs ?? null, url: call.webUrl() };
  });
  return { data: { recordings, nextCursor: null, ...truncation(calls.length, RECORDING_PAGE, 'recordings') } };
}
