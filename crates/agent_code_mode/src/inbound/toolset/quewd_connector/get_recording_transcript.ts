// get_recording_transcript: the transcript of one recording.
type Input = { recordingId: string };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const call = macro.calls.byId(input.recordingId);
  const [name, transcript] = await Promise.all([call.name(), call.transcript()]);
  return { data: { id: call.id, name: name ?? null, transcript, url: call.webUrl() } };
}
