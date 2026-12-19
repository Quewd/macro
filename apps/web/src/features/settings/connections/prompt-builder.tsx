import {
  BUILDER_LOOKS,
  BUILDER_MODELS,
  BUILDER_PANELS,
  buildPrompt,
  recommendLook,
} from '@app/features/prompt-sheet/core/builder';
import { FIELD_DEFS } from '@app/features/prompt-sheet/core/field-defs';
import type { ModelFamily } from '@app/features/prompt-sheet/core/types';
import { toast } from '@core/component/Toast/Toast';
import { useUserId } from '@core/context/user';
import { createSnippet } from '@core/util/create';
import { fireAndForget } from '@core/util/fireAndForget';
import { Button } from '@ui';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { openInComposer } from './open-in-composer';

const PANEL_NAMES = Object.keys(BUILDER_PANELS);
const SAVED_TITLE_WORDS = 6;

function titleOf(text: string): string {
  const words = text.trim().split(/\s+/).slice(0, SAVED_TITLE_WORDS);
  return words.join(' ') || 'Shot prompt';
}

/**
 * The shot builder: describe a shot, pick camera, lighting, look and format
 * settings, and see the exact prompt that "Copy" and "Try now" send. Saved
 * prompts sit beside it on the Prompts tab.
 */
export function PromptBuilder(props: { onSaved?: () => void }) {
  const userId = useUserId();
  const [text, setText] = createSignal('');
  const [model, setModel] = createSignal<ModelFamily>('seedance');
  const [panel, setPanel] = createSignal(PANEL_NAMES[0]);
  const [fields, setFields] = createStore<Record<string, string>>({});

  const prompt = createMemo(() =>
    buildPrompt({ text: text(), fields: { ...fields }, model: model() })
  );
  const suggestion = createMemo(() =>
    Object.keys(fields).length > 0 ? '' : recommendLook(text())
  );
  const defs = createMemo(() =>
    BUILDER_PANELS[panel()]
      .map((id) => FIELD_DEFS.find((def) => def.id === id))
      .filter((def) => def !== undefined)
  );

  const setField = (id: string, value: string) =>
    setFields(id, value === '' ? undefined! : value);

  const applyLook = (name: string) =>
    setFields(reconcile({ ...BUILDER_LOOKS[name] }));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt());
      toast.success('Prompt copied');
    } catch {
      toast.failure('Couldn’t copy the prompt');
    }
  };

  const save = async () => {
    const id = await createSnippet({
      title: titleOf(text()),
      content: prompt(),
      source: 'integrations-prompt-builder',
    });
    if (!id) {
      toast.failure('Couldn’t save the prompt');
      return;
    }
    toast.success('Saved to your prompts');
    props.onSaved?.();
  };

  return (
    <div class="flex flex-col gap-4 rounded-lg border border-edge p-4">
      <div class="flex items-center justify-between gap-3">
        <h3 class="text-sm font-semibold text-ink">Shot builder</h3>
        <select
          aria-label="Model"
          class="rounded-md border border-edge bg-panel px-2 py-1 text-sm text-ink"
          value={model()}
          onChange={(e) => setModel(e.currentTarget.value as ModelFamily)}
        >
          <For each={Object.entries(BUILDER_MODELS)}>
            {([id, label]) => <option value={id}>{label}</option>}
          </For>
        </select>
      </div>

      <textarea
        aria-label="Describe the shot"
        class="min-h-20 w-full resize-y rounded-md border border-edge bg-panel p-2 text-sm text-ink placeholder:text-ink-muted"
        placeholder="Describe the shot: who, where, what happens"
        value={text()}
        onInput={(e) => setText(e.currentTarget.value)}
      />

      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs text-ink-muted">Start from</span>
        <For each={Object.keys(BUILDER_LOOKS)}>
          {(name) => (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => applyLook(name)}
            >
              {name}
            </Button>
          )}
        </For>
        <Show when={suggestion()}>
          {(name) => (
            <Button variant="ghost" size="sm" onClick={() => applyLook(name())}>
              Try {name().toLowerCase()} settings
            </Button>
          )}
        </Show>
      </div>

      <div class="flex flex-col gap-3">
        <div role="tablist" class="flex gap-1">
          <For each={PANEL_NAMES}>
            {(name) => (
              <button
                type="button"
                role="tab"
                aria-selected={panel() === name}
                class="rounded-md px-2 py-1 text-sm text-ink-muted aria-selected:bg-panel aria-selected:text-ink"
                onClick={() => setPanel(name)}
              >
                {name}
              </button>
            )}
          </For>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <For each={defs()}>
            {(def) => (
              <label class="flex flex-col gap-1 text-xs text-ink-muted">
                {def.title}
                <Show
                  when={def.options.length > 0}
                  fallback={
                    <input
                      class="rounded-md border border-edge bg-panel px-2 py-1 text-sm text-ink"
                      placeholder={def.question}
                      value={fields[def.id] ?? ''}
                      onInput={(e) => setField(def.id, e.currentTarget.value)}
                    />
                  }
                >
                  <select
                    class="rounded-md border border-edge bg-panel px-2 py-1 text-sm text-ink"
                    value={fields[def.id] ?? ''}
                    onChange={(e) => setField(def.id, e.currentTarget.value)}
                  >
                    <option value="">Choose…</option>
                    <For each={def.options}>
                      {(option) => <option value={option}>{option}</option>}
                    </For>
                  </select>
                </Show>
              </label>
            )}
          </For>
        </div>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-xs text-ink-muted">Your prompt</span>
        <output
          aria-label="Prompt to copy"
          class="min-h-12 whitespace-pre-wrap rounded-md bg-panel p-3 text-sm text-ink"
        >
          {prompt() || 'Describe a shot or pick settings to see the prompt.'}
        </output>
        <div class="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={!prompt()}
            onClick={() => fireAndForget(copy(), 'copy-built-prompt')}
          >
            Copy prompt
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!prompt()}
            onClick={() => openInComposer(prompt(), userId())}
          >
            Try now
          </Button>
          <Button
            variant="secondary"
            size="md"
            disabled={!prompt()}
            onClick={() => fireAndForget(save(), 'save-built-prompt')}
          >
            Save
          </Button>
          <Button
            variant="ghost"
            size="md"
            disabled={!text() && Object.keys(fields).length === 0}
            onClick={() => {
              setText('');
              setFields(reconcile({}));
            }}
          >
            Clear
          </Button>
        </div>
      </div>
    </div>
  );
}
