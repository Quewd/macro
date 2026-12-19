import { ok } from 'neverthrow';

/**
 * Stands in for the cheap model call in the sections fixture. It reads the
 * same prompt the app sends and answers in the same JSON, by keyword, so the
 * app's own prompt building, parsing and filing run for real around it.
 */
export async function dcsCompletion(body: {
  messages: { content: unknown }[];
}) {
  const prompt = String(body.messages[0]?.content ?? '');
  const existing: string[] = JSON.parse(
    /Existing sections: (\[.*?\])\./.exec(prompt)?.[1] ?? '[]'
  );
  const threads: { id: string; title: string }[] = JSON.parse(
    /Threads: (\[.*\])$/m.exec(prompt)?.[1] ?? '[]'
  );
  const client = existing.find((name) => /client/i.test(name));
  const assignments = threads.map(({ id, title }) => {
    let section: string | null = null;
    if (/invoice|logo|brand|contract|acme/i.test(title) && client)
      section = client;
    else if (/recipe|dinner|bake/i.test(title)) section = 'Recipes';
    return { id, section };
  });
  (window as unknown as { __modelCalls: number }).__modelCalls =
    ((window as unknown as { __modelCalls?: number }).__modelCalls ?? 0) + 1;
  await new Promise((resolve) => setTimeout(resolve, 120));
  return ok({
    choices: [{ message: { content: JSON.stringify({ assignments }) } }],
  });
}
