import { t } from '@app/lib/i18n';
import { cn } from '@ui';
import { createEffect } from 'solid-js';
import type { ComposerTool } from '../core/tools';
import { translateToolName } from '../primitives/composer-tools';
import { ToolIcon } from './ToolIcon';

/** One tool in the `/` or `@` menu: its icon and name, 44px tall on touch. */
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
  const label = () => {
    const tool = props.tool;
    if (tool.kind === 'builtin') return translateToolName(tool.nameKey);
    if (tool.kind === 'connect')
      return t('composerTools.connect', { name: tool.name });
    return tool.name;
  };
  return (
    <div
      ref={ref}
      role="option"
      aria-selected={props.selected}
      data-composer-tool={props.tool.id}
      data-composer-tool-kind={props.tool.kind}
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
          icon={props.tool.kind === 'builtin' ? props.tool.icon : undefined}
          appSlug={props.tool.kind === 'builtin' ? null : props.tool.appSlug}
          name={props.tool.kind === 'builtin' ? label() : props.tool.name}
          class="size-4 shrink-0 text-ink-muted"
        />
      </div>
      <span
        class={cn(
          'min-w-0 max-w-full overflow-hidden text-nowrap text-xs sm:text-sm font-medium',
          props.tool.kind === 'connect' ? 'text-ink-muted' : 'text-ink'
        )}
        style={{ 'text-overflow': 'ellipsis' }}
        title={label()}
      >
        {label()}
      </span>
    </div>
  );
}
