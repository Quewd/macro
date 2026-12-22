import { t } from '@app/lib/i18n';
import { Button } from '@ui/components/Button';
import { CloseIcon, LoadingIcon } from '@ui/icons';
import { For, type JSX, Show } from 'solid-js';
import { MAX_REFERENCES, type StudioGeneration } from '../core/history';
import type { StudioAspect, StudioTool } from '../core/tools';
import { isToolReady } from '../core/tools';
import { toolPlaceholder } from './tool-card';

/**
 * The floating prompt box: prompt, references, model, shape and Generate.
 * A tool with no model connected here shows the same box with Generate off.
 */
export function Composer(props: {
  tool: StudioTool;
  prompt: string;
  onPrompt: (prompt: string) => void;
  aspect: StudioAspect;
  onAspect: (aspect: StudioAspect) => void;
  references: StudioGeneration[];
  onRemoveReference: (generation: StudioGeneration) => void;
  generating: boolean;
  error: string | undefined;
  /** Offered beside the error when it can be retried without a new charge. */
  onRetry?: () => void;
  onGenerate: () => void;
}) {
  const ready = () => isToolReady(props.tool);
  const canGenerate = () =>
    ready() && !props.generating && props.prompt.trim().length > 0;
  const submit: JSX.EventHandler<HTMLFormElement, SubmitEvent> = (event) => {
    event.preventDefault();
    if (canGenerate()) props.onGenerate();
  };
  return (
    <form
      onSubmit={submit}
      class="flex w-full max-w-[880px] flex-col gap-3 rounded-[20px] border border-edge-muted bg-panel p-3 shadow-lg"
      data-testid="studio-composer"
    >
      <Show when={!ready()}>
        <div
          class="rounded-xl border border-edge-muted bg-page px-3 py-2"
          data-testid="studio-not-connected"
        >
          <p class="font-medium text-ink text-sm">{t('studio.notConnected')}</p>
          <p class="text-ink-muted text-xs">{t('studio.notConnectedBody')}</p>
        </div>
      </Show>
      <Show when={props.references.length > 0}>
        <div class="flex gap-2">
          <For each={props.references}>
            {(reference) => (
              <div class="relative size-12 overflow-hidden rounded-lg border border-edge-muted">
                <img
                  src={reference.url}
                  alt=""
                  class="size-full object-cover"
                />
                <button
                  type="button"
                  class="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-page text-ink"
                  aria-label={t('studio.removeReference')}
                  onClick={() => props.onRemoveReference(reference)}
                >
                  <CloseIcon class="size-3" />
                </button>
              </div>
            )}
          </For>
          <span class="self-end text-ink-muted text-xs">
            {t('studio.referencesFull', { count: MAX_REFERENCES })}
          </span>
        </div>
      </Show>
      <textarea
        value={props.prompt}
        onInput={(event) => props.onPrompt(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            if (canGenerate()) props.onGenerate();
          }
        }}
        rows={2}
        aria-label={t('studio.promptLabel')}
        placeholder={toolPlaceholder(props.tool)}
        disabled={!ready()}
        class="w-full resize-none bg-transparent px-1 text-base text-ink outline-none placeholder:text-ink-muted disabled:opacity-60"
        data-testid="studio-prompt"
      />
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="inline-flex h-8 items-center rounded-full border border-edge-muted px-3 text-ink text-sm"
          title={t('studio.model')}
          data-testid="studio-model"
        >
          {props.tool.models[0]?.label ?? t('studio.notConnected')}
        </span>
        <div
          class="flex items-center gap-1"
          role="group"
          aria-label={t('studio.aspectRatio')}
        >
          <For each={props.tool.aspects}>
            {(aspect) => (
              <Button
                type="button"
                variant="value"
                size="sm"
                // The chosen shape stays blue while hovered.
                class={
                  props.aspect === aspect
                    ? 'bg-accent/12 text-accent not-touch:not-data-disabled:hover:bg-accent/12'
                    : ''
                }
                aria-pressed={props.aspect === aspect}
                disabled={!ready()}
                onClick={() => props.onAspect(aspect)}
              >
                {aspect}
              </Button>
            )}
          </For>
        </div>
        <div class="ml-auto">
          <Button
            type="submit"
            variant="primary"
            size="md"
            // Generate is the composer's send: Quewd blue, like Send.
            finish="brand"
            disabled={!canGenerate()}
            data-testid="studio-generate"
          >
            <Show when={props.generating}>
              <LoadingIcon class="size-4 animate-spin" />
            </Show>
            {props.generating ? t('studio.generating') : t('studio.generate')}
          </Button>
        </div>
      </div>
      <Show when={props.error}>
        {(error) => (
          <div class="flex items-center gap-2">
            <p
              class="text-failure text-sm"
              role="alert"
              data-testid="studio-error"
            >
              {error()}
            </p>
            <Show when={props.onRetry}>
              {(onRetry) => (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onRetry()()}
                  data-testid="studio-retry-record"
                >
                  {t('studio.tryAgain')}
                </Button>
              )}
            </Show>
          </div>
        )}
      </Show>
    </form>
  );
}
