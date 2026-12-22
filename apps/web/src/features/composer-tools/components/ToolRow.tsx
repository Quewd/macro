import { cn } from '@ui';
import { createEffect } from 'solid-js';
import type { ComposerTool } from '../core/tools';
import { translateToolName } from '../primitives/composer-tools';
import { ToolIcon } from './ToolIcon';

/** One built-in tool in the `/` menu, laid out like its connection rows. */
export function ToolRow(props: {
  tool: ComposerTool;
  selected: boolean;
  onSelect: () => void;
  onHover: () => void;
}) {
  let ref: HTMLDivElement | undefined;
  createEffect(() => {
    if (props.selected) ref?.scrollIntoView({ block: 'nearest' });
  });
  const label = () => translateToolName(props.tool.nameKey);
  return (
    <div
      ref={ref}
      data-composer-tool={props.tool.id}
      class={cn(
        'group flex items-center touch:min-h-[44px] p-1.5 mx-1.5 rounded-md',
        { 'bg-ink/5': props.selected }
      )}
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={props.onHover}
      onClick={(event) => {
        event.stopPropagation();
        props.onSelect();
      }}
    >
      <div class="mr-2 flex items-center">
        <ToolIcon
          icon={props.tool.icon}
          name={label()}
          class="size-4 shrink-0 text-ink-muted"
        />
      </div>
      <span
        class="min-w-0 max-w-full overflow-hidden text-nowrap text-ink text-xs sm:text-sm font-medium"
        style={{ 'text-overflow': 'ellipsis' }}
        title={label()}
      >
        {label()}
      </span>
    </div>
  );
}
