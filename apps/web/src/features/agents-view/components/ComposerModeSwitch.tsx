import { t } from '@app/lib/i18n';
import ChatIcon from '@icon/system/regular/chat-circle.svg';
import CodeIcon from '@icon/system/regular/code.svg';
import { Button } from '@ui';
import { For } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import type { AgentsMode, ComposerMode } from '../core/mode';

const MODES = [
  {
    value: 'chat' as const,
    get label() {
      return t('nav.composerChat');
    },
    icon: ChatIcon,
  },
  {
    value: 'code' as const,
    get label() {
      return t('nav.composerCode');
    },
    icon: CodeIcon,
  },
];

/** Chat or Code for a new conversation: two quiet icons beside the +. */
export function ComposerModeSwitch(props: {
  mode: ComposerMode;
  onModeChange: (mode: AgentsMode) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t('nav.composerMode')}
      class="flex items-center gap-px"
      data-composer-mode-switch=""
    >
      <For each={MODES}>
        {(option) => (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={option.label}
            aria-pressed={props.mode === option.value}
            tooltip={{ content: option.label }}
            data-composer-mode={option.value}
            onClick={() => props.onModeChange(option.value)}
          >
            <Dynamic component={option.icon} class="size-4" />
          </Button>
        )}
      </For>
    </div>
  );
}
