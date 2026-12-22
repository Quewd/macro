import { t } from '@app/lib/i18n';
import { LexicalWrapperContext } from '@core/component/LexicalMarkdown/context/LexicalWrapperContext';
import type { ToolMentionDecoratorProps } from '@quewd/lexical-core';
import { cn } from '@ui/utils/classname';
import { useContext } from 'solid-js';
import { builtinIconOf, ToolIcon } from './ToolIcon';

/**
 * The chip for a tool the person picked: its icon and name, in the message
 * box and in the sent message alike.
 */
export function ToolChip(props: ToolMentionDecoratorProps) {
  const lexicalWrapper = useContext(LexicalWrapperContext);
  const isSelectedAsNode = () => {
    const selection = lexicalWrapper?.selection;
    return selection?.type === 'node' && selection.nodeKeys.has(props.key);
  };
  return (
    <span
      data-tool-mention={props.id}
      data-tool-kind={props.kind}
      aria-label={t('composerTools.chipLabel', { name: props.name })}
      class={cn(
        'inline-flex max-w-full items-center gap-1 rounded-md bg-accent/8 px-1 py-px align-baseline text-accent cursor-default',
        isSelectedAsNode() && 'bg-active'
      )}
    >
      <ToolIcon
        icon={props.kind === 'builtin' ? builtinIconOf(props.id) : undefined}
        appSlug={props.appSlug}
        name={props.name}
        class="size-3.5 shrink-0"
      />
      <span class="min-w-0 truncate">{props.name}</span>
    </span>
  );
}
