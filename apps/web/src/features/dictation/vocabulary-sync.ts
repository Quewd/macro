import {
  useSetVoiceVocabularyMutation,
  useVoiceVocabularyQuery,
} from '@queries/auth/voice-vocabulary';
import { createEffect, createSignal, onCleanup, untrack } from 'solid-js';
import {
  dictionaryText,
  setDictionaryText,
  setSnippetsText,
  snippetsText,
} from './settings';

/** The two lists as the user edits them in Settings. */
export interface VocabularyText {
  dictionary: string;
  snippets: string;
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** Union of lines, first occurrence wins; `key` says which lines are the same. */
function union(
  first: string,
  second: string,
  key: (line: string) => string
): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of [...lines(first), ...lines(second)]) {
    const id = key(line).toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(line);
  }
  return out.join('\n');
}

const snippetTrigger = (line: string) => line.split('=>')[0]?.trim() ?? line;

/** Everything from both, the account's version first and winning a clash. */
export function mergeVocabulary(
  account: VocabularyText,
  device: VocabularyText
): VocabularyText {
  return {
    dictionary: union(account.dictionary, device.dictionary, (line) => line),
    snippets: union(account.snippets, device.snippets, snippetTrigger),
  };
}

const same = (a: VocabularyText, b: VocabularyText) =>
  a.dictionary === b.dictionary && a.snippets === b.snippets;

/**
 * What to do so this device and the account agree. `synced` is what both held
 * the last time they agreed; none means this is the first sync.
 */
export function reconcileVocabulary(input: {
  remote: VocabularyText;
  local: VocabularyText;
  synced?: VocabularyText;
}): { adopt?: VocabularyText; push?: VocabularyText } {
  const { remote, local, synced } = input;
  if (!synced || (!same(remote, synced) && !same(local, synced))) {
    if (same(remote, local)) return {};
    const merged = mergeVocabulary(remote, local);
    return {
      ...(same(merged, local) ? {} : { adopt: merged }),
      ...(same(merged, remote) ? {} : { push: merged }),
    };
  }
  if (!same(remote, synced)) return { adopt: remote };
  if (!same(local, synced)) return { push: local };
  return {};
}

const PUSH_DELAY_MS = 1500;

/**
 * Keeps the dictionary and snippets on the account, so they follow the person
 * to every device. History is not synced; it stays on the device.
 */
export function useVocabularySync(): void {
  const remote = useVoiceVocabularyQuery();
  const save = useSetVoiceVocabularyMutation();
  const [synced, setSynced] = createSignal<VocabularyText | undefined>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));

  const local = (): VocabularyText => ({
    dictionary: dictionaryText(),
    snippets: snippetsText(),
  });

  const apply = (plan: ReturnType<typeof reconcileVocabulary>) => {
    if (plan.adopt) {
      setDictionaryText(plan.adopt.dictionary);
      setSnippetsText(plan.adopt.snippets);
    }
    if (plan.push) {
      const next = plan.push;
      save.mutate(next, { onSuccess: () => setSynced(next) });
    } else if (plan.adopt) {
      setSynced(plan.adopt);
    }
  };

  // The account's words arrived (or changed on another device).
  createEffect(() => {
    const data = remote.data;
    if (!data) return;
    const account = { dictionary: data.dictionary, snippets: data.snippets };
    const plan = untrack(() =>
      reconcileVocabulary({ remote: account, local: local(), synced: synced() })
    );
    if (Object.keys(plan).length === 0) setSynced(account);
    else apply(plan);
  });

  // The person edited the lists here: save after they stop typing.
  createEffect(() => {
    const now = local();
    const base = synced();
    if (!base || same(now, base)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!same(local(), untrack(synced) ?? now)) {
        const next = local();
        save.mutate(next, { onSuccess: () => setSynced(next) });
      }
    }, PUSH_DELAY_MS);
  });
}
