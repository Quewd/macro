import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import ChatIcon from '@icon/system/regular/chat-circle.svg';
import CheckIcon from '@icon/system/regular/check.svg';
import CodeIcon from '@icon/system/regular/code.svg';
import { Dropdown } from '@ui';
import { For, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import type { AgentsMode } from '../core/mode';
import { composerMode, setComposerMode } from '../primitives/workspace-mode';

const MODES = [
  {
    value: 'chat' as const,
    label: 'Chat',
    detail: 'Ask, create and get work done',
    icon: ChatIcon,
  },
  {
    value: 'code' as const,
    label: 'Code',
    detail: 'Build, debug and ship',
    icon: CodeIcon,
  },
];

/**
 * Chat and Code as menu rows, as Codex's ChatGPT / Codex switcher: a title,
 * one line under it, and a check on the one in use. Picking one sets every
 * composer's mode.
 */
export function ComposerModeItems(props: {
  onPicked?: (mode: AgentsMode) => void;
}) {
  return (
    <Dropdown.Group aria-label="Mode" data-composer-mode-group="">
      <For each={MODES}>
        {(option) => (
          <Dropdown.Item
            class="h-auto items-start gap-2.5 py-2"
            data-composer-mode-item={option.value}
            aria-checked={composerMode() === option.value}
            onSelect={() => {
              setComposerMode(option.value);
              props.onPicked?.(option.value);
            }}
          >
            <Dynamic
              component={option.icon}
              class="mt-0.5 size-4 shrink-0 text-ink-muted"
            />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-sm font-medium text-ink">
                {option.label}
              </span>
              <span class="truncate text-xs text-ink-extra-muted">
                {option.detail}
              </span>
            </span>
            <Show when={composerMode() === option.value}>
              <CheckIcon class="mt-0.5 size-4 shrink-0 text-accent" />
            </Show>
          </Dropdown.Item>
        )}
      </For>
    </Dropdown.Group>
  );
}

/**
 * The phone's title: the page's name (Code added while Code is in use),
 * opening the same Chat / Code menu. Naming the page keeps Home from reading
 * as "Chat" beside the Chat page.
 */
export function ComposerModeTitle(props: { title: string }) {
  return (
    <Dropdown placement="bottom">
      <Dropdown.Trigger
        variant="ghost"
        size="sm"
        class="pointer-events-auto mx-auto w-max text-base font-semibold text-ink"
        data-composer-mode-title=""
      >
        <span>
          {props.title}
          <Show when={composerMode() === 'code'}>
            <span class="font-normal text-ink-muted"> · Code</span>
          </Show>
        </span>
        <CaretDownIcon class="size-3 shrink-0 transition-transform in-data-expanded:rotate-180" />
      </Dropdown.Trigger>
      <Dropdown.Content class="min-w-[16rem]">
        <ComposerModeItems />
      </Dropdown.Content>
    </Dropdown>
  );
}
