import { t } from '@app/lib/i18n';
import { FileIcon, ImageIcon, VideoFileIcon } from '@ui/icons';
import { match } from 'ts-pattern';
import { isToolReady, type StudioTool, TOOL_MESSAGE_KEYS } from '../core/tools';

export function ToolMediaIcon(props: { tool: StudioTool; class?: string }) {
  return match(props.tool.media)
    .with('image', () => <ImageIcon class={props.class} />)
    .with('video', () => <VideoFileIcon class={props.class} />)
    .with('audio', () => <FileIcon class={props.class} />)
    .exhaustive();
}

export const toolLabel = (tool: StudioTool) =>
  t(`studio.tool_${TOOL_MESSAGE_KEYS[tool.id]}_label`);

export const toolBlurb = (tool: StudioTool) =>
  t(`studio.tool_${TOOL_MESSAGE_KEYS[tool.id]}_blurb`);

export const toolPlaceholder = (tool: StudioTool) =>
  t(`studio.tool_${TOOL_MESSAGE_KEYS[tool.id]}_placeholder`);

/** One tool on the hub: its name, what it does, and whether it runs here. */
export function ToolCard(props: { tool: StudioTool; onOpen: () => void }) {
  const ready = () => isToolReady(props.tool);
  return (
    <button
      type="button"
      onClick={() => props.onOpen()}
      class="group flex min-h-32 flex-col gap-3 rounded-2xl border border-edge-muted bg-panel p-4 text-left not-touch:hover:border-accent not-touch:hover:bg-hover"
      data-testid={`studio-tool-${props.tool.id}`}
    >
      <div class="flex items-center justify-between gap-2">
        <span class="flex size-9 items-center justify-center rounded-xl bg-accent/12 text-accent">
          <ToolMediaIcon tool={props.tool} class="size-5" />
        </span>
        <span
          class={
            ready()
              ? 'rounded-full bg-accent/15 px-2 py-0.5 font-medium text-accent text-xs'
              : 'rounded-full border border-edge-muted px-2 py-0.5 text-ink-muted text-xs'
          }
        >
          {ready() ? t('studio.ready') : t('studio.notConnected')}
        </span>
      </div>
      <div class="flex flex-col gap-1">
        <span class="font-semibold text-ink text-sm">
          {toolLabel(props.tool)}
        </span>
        <span class="text-ink-muted text-xs leading-snug">
          {toolBlurb(props.tool)}
        </span>
      </div>
    </button>
  );
}
