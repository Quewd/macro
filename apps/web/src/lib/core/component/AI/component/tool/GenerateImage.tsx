import {
  type ChatImageSave,
  createChatImageAssets,
} from '@app/features/studio/primitives/save-chat-image';
import { fireAndForget } from '@core/util/fireAndForget';
import { constrainImageDimensions } from '@quewd/lexical-core/utils/media';
import { Button } from '@ui';
import { LoadingIcon as LoadingSpinner } from '@ui/icons';
import { createEffect, createSignal, on, Show, untrack } from 'solid-js';
import { createToolRenderer, useToolError } from './ToolRenderer';

/** Says when the server's copy into Assets failed, and offers it again. */
function NotSavedToAssets(props: {
  state: ChatImageSave;
  onRetry: () => void;
}) {
  return (
    <Show when={props.state !== 'saved'}>
      <div class="flex items-center gap-2 text-sm text-ink-muted" role="status">
        <span>
          {props.state === 'saving'
            ? 'Saving to Assets…'
            : 'Not saved to Assets. It is in Studio History.'}
        </span>
        <Show when={props.state === 'failed'}>
          <Button size="sm" variant="secondary" onClick={() => props.onRetry()}>
            Try again
          </Button>
        </Show>
      </div>
    </Show>
  );
}

function GeneratedImage(props: {
  url: string;
  width?: number | null;
  height?: number | null;
}) {
  const dimensions = () =>
    constrainImageDimensions(
      props.width ?? undefined,
      props.height ?? undefined,
      undefined,
      384
    );
  const [failedUrl, setFailedUrl] = createSignal<string>();
  return (
    <div
      class="relative my-2 max-w-full"
      style={{
        width: dimensions() ? `${dimensions()!.width}px` : undefined,
        'aspect-ratio': dimensions()
          ? `${dimensions()!.width} / ${dimensions()!.height}`
          : undefined,
      }}
    >
      <Show
        when={failedUrl() !== props.url}
        fallback={
          <div
            role="status"
            class="flex h-full items-center justify-center text-sm text-ink-muted"
          >
            Preview unavailable
          </div>
        }
      >
        <img
          src={props.url}
          alt="Generated image"
          width={dimensions()?.width}
          height={dimensions()?.height}
          class="block h-auto max-h-96 w-auto max-w-full rounded-xl"
          style={
            dimensions()
              ? { width: '100%', height: '100%', 'object-fit': 'contain' }
              : undefined
          }
          onError={() => setFailedUrl(props.url)}
        />
      </Show>
    </div>
  );
}

export const generateImageHandler = createToolRenderer({
  name: 'GenerateImage',
  render: (ctx) => {
    const error = () => useToolError();
    // The server files the image into Assets and Studio History itself. A
    // card that saw the call running refreshes Studio's History (a read only
    // where a Studio page is open); a reopened thread does nothing.
    const sawRunning = untrack(() => !ctx.response?.data);
    const assets = createChatImageAssets();
    createEffect(
      on(
        () => ctx.response?.data?.studioGenerationId,
        (generationId) => {
          if (!sawRunning || !generationId) return;
          fireAndForget(assets.refresh(), 'studio');
        }
      )
    );
    const saveState = (): ChatImageSave => {
      const data = ctx.response?.data;
      if (!data?.studioGenerationId || data.savedToAssets !== false) {
        return 'saved';
      }
      return assets.state(data.studioGenerationId) ?? 'failed';
    };
    const retry = () => {
      const generationId = ctx.response?.data?.studioGenerationId;
      if (generationId) fireAndForget(assets.retry(generationId), 'studio');
    };
    return (
      <Show
        when={ctx.response?.data}
        fallback={
          <div
            class="flex items-center gap-2 py-4 text-sm text-ink-muted"
            role="status"
          >
            <Show
              when={!error()}
              fallback={
                error()?.kind === 'stopped'
                  ? 'Image generation stopped'
                  : 'Image generation failed'
              }
            >
              <LoadingSpinner class="size-4 animate-spin" />
              <span>Generating image</span>
            </Show>
          </div>
        }
      >
        {(result) => (
          <>
            <GeneratedImage
              url={result().url}
              width={result().width}
              height={result().height}
            />
            <NotSavedToAssets state={saveState()} onRetry={retry} />
          </>
        )}
      </Show>
    );
  },
});
