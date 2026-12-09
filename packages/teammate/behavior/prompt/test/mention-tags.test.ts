// The charter's "Mentioning Quewd items" is Quewd's own agent's mention
// rules word for word: one text, kept in crates/prompt, copied here because
// the runtime ships this package alone.
import { expect, test } from 'bun:test';
import { join } from 'node:path';

const repository = join(import.meta.dir, '..', '..', '..', '..', '..');

test("the mention rules are Quewd's own agent's, word for word", async () => {
  const ours = await Bun.file(
    join(import.meta.dir, '..', 'charter', 'mention-tags.md')
  ).text();
  const macros = await Bun.file(
    join(repository, 'crates', 'prompt', 'src', 'mention_tags.md')
  ).text();
  expect(ours).toBe(macros);
});
