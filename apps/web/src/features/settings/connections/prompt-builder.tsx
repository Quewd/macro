import {
  BUILDER_LOOKS,
  BUILDER_MODELS,
  BUILDER_PANELS,
  type BuilderReference,
  buildPrompt,
  MAX_REFERENCES,
  REFERENCE_ROLES,
  type ReferenceRoleName,
  recommendLook,
  sampleImage,
} from '@app/features/prompt-sheet/core/builder';
import { FIELD_DEFS } from '@app/features/prompt-sheet/core/field-defs';
import type { ModelFamily } from '@app/features/prompt-sheet/core/types';
import { toast } from '@core/component/Toast/Toast';
import { useUserId } from '@core/context/user';
import { createSnippet } from '@core/util/create';
import { fireAndForget } from '@core/util/fireAndForget';
import { Button } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  Show,
} from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { openInComposer } from './open-in-composer';

const PANEL_NAMES = Object.keys(BUILDER_PANELS);
/** The full sheet, by stage: Shot, Rig (camera and light) and Post. */
const STAGES: Record<string, string> = {
  Shot: 'shot',
  Rig: 'rig',
  Post: 'post',
  Output: 'out',
};
const TAB_NAMES = [...PANEL_NAMES, ...Object.keys(STAGES)];

function groupsOf(stage: string): string[] {
  return [
    ...new Set(
      FIELD_DEFS.filter((def) => def.stage === stage).map((def) => def.group)
    ),
  ];
}

const groupTitle = (id: string) =>
  id[0].toUpperCase() + id.slice(1).replaceAll('_', ' ');

type LoadedReference = BuilderReference & { id: number; name: string };

/** Colours and brightness of an image file, measured on a small copy. */
async function measure(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 64 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  context.drawImage(bitmap, 0, 0, width, height);
  const sample = sampleImage(
    context.getImageData(0, 0, width, height).data,
    bitmap.width,
    bitmap.height
  );
  bitmap.close();
  return sample;
}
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
export function PromptBuilder(props: {
  onSaved?: () => void;
  /** Words to start from, e.g. a saved prompt reopened. */
  seed?: { text: string; n: number };
}) {
  const userId = useUserId();
  const [text, setText] = createSignal('');
  const [model, setModel] = createSignal<ModelFamily>('seedance');
  const [panel, setPanel] = createSignal(TAB_NAMES[0]);
  const [group, setGroup] = createSignal('subject');
  const [references, setReferences] = createSignal<LoadedReference[]>([]);
  let nextReference = 0;

  createEffect(
    on(
      () => props.seed?.n,
      () => {
        const seed = props.seed;
        if (seed) {
          setText(seed.text);
          setFields(reconcile({}));
          setReferences([]);
        }
      },
      { defer: true }
    )
  );

  const addImages = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])].slice(
      0,
      MAX_REFERENCES - references().length
    );
    input.value = '';
    for (const file of files) {
      nextReference += 1;
      const id = nextReference;
      try {
        const sample = await measure(file);
        setReferences((current) => [
          ...current,
          { id, name: file.name, role: 'Framing', sample },
        ]);
      } catch {
        toast.failure(`Couldn’t read ${file.name}`);
      }
    }
  };
  const [fields, setFields] = createStore<Record<string, string>>({});

  const prompt = createMemo(() =>
    buildPrompt({
      text: text(),
      fields: { ...fields },
      model: model(),
      references: references(),
    })
  );
  const suggestion = createMemo(() =>
    Object.keys(fields).length > 0 ? '' : recommendLook(text())
  );
  const stage = () => STAGES[panel()];
  const groups = createMemo(() => (stage() ? groupsOf(stage()) : []));
  const shownGroup = () =>
    groups().includes(group()) ? group() : (groups()[0] ?? '');
  const defs = createMemo(() => {
    const quick = BUILDER_PANELS[panel()];
    if (quick)
      return quick
        .map((id) => FIELD_DEFS.find((def) => def.id === id))
        .filter((def) => def !== undefined);
    return FIELD_DEFS.filter(
      (def) =>
        def.stage === stage() &&
        def.group === shownGroup() &&
        def.id !== 'intent'
    );
  });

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
          <For each={TAB_NAMES}>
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
        <Show when={groups().length > 1}>
          <select
            aria-label="Settings group"
            class="w-fit rounded-md border border-edge bg-panel px-2 py-1 text-sm text-ink"
            value={shownGroup()}
            onChange={(e) => setGroup(e.currentTarget.value)}
          >
            <For each={groups()}>
              {(id) => <option value={id}>{groupTitle(id)}</option>}
            </For>
          </select>
        </Show>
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
        <span class="text-xs text-ink-muted">
          References (up to {MAX_REFERENCES})
        </span>
        <For each={references()}>
          {(reference) => (
            <div class="flex items-center gap-2 text-sm">
              <span class="min-w-0 flex-1 truncate text-ink">
                {reference.name}
              </span>
              <select
                aria-label={`Role of ${reference.name}`}
                class="rounded-md border border-edge bg-panel px-2 py-1 text-sm text-ink"
                value={reference.role}
                onChange={(e) =>
                  setReferences((current) =>
                    current.map((item) =>
                      item.id === reference.id
                        ? {
                            ...item,
                            role: e.currentTarget.value as ReferenceRoleName,
                          }
                        : item
                    )
                  )
                }
              >
                <For each={Object.keys(REFERENCE_ROLES)}>
                  {(role) => <option value={role}>{role}</option>}
                </For>
              </select>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setReferences((current) =>
                    current.filter((item) => item.id !== reference.id)
                  )
                }
              >
                Remove
              </Button>
            </div>
          )}
        </For>
        <Show when={references().length < MAX_REFERENCES}>
          <div>
            <input
              type="file"
              id="builder-reference-files"
              class="sr-only"
              accept="image/*"
              multiple
              onChange={(e) =>
                fireAndForget(addImages(e.currentTarget), 'builder-images')
              }
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                document.getElementById('builder-reference-files')?.click()
              }
            >
              Add reference image
            </Button>
          </div>
        </Show>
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
            disabled={
              !text() &&
              Object.keys(fields).length === 0 &&
              references().length === 0
            }
            onClick={() => {
              setText('');
              setFields(reconcile({}));
              setReferences([]);
            }}
          >
            Clear
          </Button>
        </div>
      </div>
    </div>
  );
}
