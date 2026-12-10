import { createAgentRosterSource } from '@app/features/agents-view/queries/agent-roster-source';
import { useCreateMenuBlocks } from '@app/features/command/Launcher';
import type { CreatableBlock } from '@app/features/command/types';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import { itemToBlockName } from '@core/constant/allBlocks';
import { useQuickAccess } from '@core/context/quickAccess';
import type { EntityItem } from '@core/context/quickAccess/types';
import { BUCKET_COMBINATIONS } from '@core/context/quickAccess/types';
import { debouncedDependent } from '@core/util/debounce';
import { Entity } from '@entity';
import ChatsIcon from '@icon/system/regular/chats.svg';
import GlobeIcon from '@icon/system/regular/globe.svg';
import MagnifyingGlassIcon from '@icon/system/regular/magnifying-glass.svg';
import { Dropdown } from '@ui';
import { createMemo, createSignal, For, onMount, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { parseAddressInput, webSearchUrl } from '../core/address';
import {
  agentChatChoices,
  agentChatContent,
  launcherTiles,
} from '../core/launcher';
import { BROWSER_COMPONENT_ID, newTabContent } from '../core/routes';

const RECENT_LIMIT = 8;

/**
 * What a new split or tab opens: one box to search files or enter a web
 * address, a row of things to start (a chat, a document, a sheet, a canvas, a
 * browser tab, and the rest of the create menu), and recent files. Each choice
 * replaces this page in the same split.
 */
export function NewTabView(props: {
  /**
   * Shown in a browser panel's new tab: web addresses open in that tab, and
   * anything else opens in a split beside the panel and the tab closes.
   */
  inPanel?: { openUrl: (url?: string) => void; leave: () => void };
}) {
  // Absent in the window's right panel, which is not a split.
  const panel = useSplitPanel();
  const [text, setText] = createSignal('');
  const search = debouncedDependent(text, 120);
  let input!: HTMLInputElement;

  const files = useQuickAccess().useList({
    buckets: BUCKET_COMBINATIONS.documents,
    searchTerm: () => search().trim(),
  });
  const shownFiles = createMemo(() =>
    (files.items() as EntityItem[]).slice(0, RECENT_LIMIT)
  );
  const address = createMemo(() => parseAddressInput(text()));
  const blocks = useCreateMenuBlocks();
  const tiles = createMemo(() => launcherTiles(blocks()));
  const agents = createAgentRosterSource();
  const agentChoices = createMemo(() => agentChatChoices(agents.roster()));

  onMount(() => {
    if (!props.inPanel) panel?.handle.setDisplayName(t('browserTab.newTab'));
    input.focus();
  });

  // In a panel, the picked thing gets a split of its own beside it.
  const besidePanel = () => {
    if (!props.inPanel) return false;
    globalSplitManager()?.openWithSplit(newTabContent(), {
      preferNewSplit: true,
      allowDuplicate: true,
      activate: true,
    });
    props.inPanel.leave();
    return true;
  };

  const openBrowser = (url?: string) => {
    if (props.inPanel) return props.inPanel.openUrl(url);
    panel?.handle.replace({
      next: {
        type: 'component',
        id: BROWSER_COMPONENT_ID,
        params: url ? { url } : {},
      },
    });
  };

  const openFile = (item: EntityItem) => {
    if (item.data.type === 'foreign') return;
    const next = { type: itemToBlockName(item.data), id: item.id };
    if (props.inPanel) {
      globalSplitManager()?.openWithSplit(next, {
        preferNewSplit: true,
        activate: true,
      });
      return props.inPanel.leave();
    }
    panel?.handle.replace({ next });
  };

  // Creatables open in the active split, so this one becomes active first.
  const create = (block: CreatableBlock) => {
    if (!besidePanel() && panel)
      globalSplitManager()?.activateSplit(panel.handle.id);
    block.keyDownHandler();
  };

  // A new conversation with the picked agent replaces this page, so each
  // split started from the launcher holds its own chat, side by side.
  const startAgentChat = (agent: { id: string; kind: 'agent' | 'coder' }) => {
    const next = agentChatContent(agent);
    if (props.inPanel) {
      globalSplitManager()?.openWithSplit(next, {
        preferNewSplit: true,
        allowDuplicate: true,
        activate: true,
      });
      return props.inPanel.leave();
    }
    panel?.handle.replace({ next });
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const typed = address();
    if (typed.kind === 'url') return openBrowser(typed.url);
    const first = shownFiles()[0];
    if (typed.kind === 'search' && first && search() === text()) {
      return openFile(first);
    }
    if (typed.kind === 'search') openBrowser(webSearchUrl(typed.query));
  };

  return (
    <div
      data-new-tab-launcher
      class="flex size-full min-h-0 justify-center overflow-y-auto bg-surface"
    >
      <div class="flex w-full max-w-[640px] flex-col gap-8 px-6 pt-[14vh] pb-10">
        <form onSubmit={submit}>
          <label class="flex h-11 items-center gap-2.5 rounded-xl border border-edge-muted bg-surface px-3.5 shadow-sm shadow-drop-shadow focus-within:border-edge">
            <MagnifyingGlassIcon class="size-4 shrink-0 text-ink-muted" />
            <input
              ref={input}
              data-new-tab-input
              aria-label={t('browserTab.launcherSearchPlaceholder')}
              class="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-extra-muted"
              placeholder={t('browserTab.launcherSearchPlaceholder')}
              spellcheck={false}
              autocomplete="off"
              value={text()}
              onInput={(event) => setText(event.currentTarget.value)}
            />
          </label>
          <Show when={address().kind !== 'empty'}>
            <button
              type="submit"
              class="mt-1 flex h-9 w-full items-center gap-2.5 rounded-lg px-3.5 text-left text-sm text-ink hover:bg-hover"
            >
              <GlobeIcon class="size-4 shrink-0 text-ink-muted" />
              <span class="truncate">
                <Show
                  when={address().kind === 'url'}
                  fallback={t('browserTab.launcherSearchWeb', {
                    query: text().trim(),
                  })}
                >
                  {t('browserTab.launcherOpenUrl', { url: text().trim() })}
                </Show>
              </span>
            </button>
          </Show>
        </form>

        <section class="@container flex flex-col gap-2">
          <h2 class="px-1 text-xs font-medium text-ink-muted">
            {t('browserTab.launcherOpen')}
          </h2>
          <div class="grid grid-cols-3 gap-2 @[32rem]:grid-cols-4">
            <button
              type="button"
              data-new-tab-tile="browser"
              class="flex h-16 flex-col items-start justify-between rounded-lg border border-edge-muted p-2.5 text-left text-sm text-ink hover:bg-hover"
              onClick={() => openBrowser()}
            >
              <GlobeIcon class="size-4 text-ink-muted" />
              <span class="truncate">{t('browserTab.browser')}</span>
            </button>
            <Dropdown>
              <Dropdown.Trigger
                variant="ghost"
                data-new-tab-tile="agent-chat"
                class="flex h-16 flex-col items-start justify-between rounded-lg border border-edge-muted p-2.5 text-left text-sm font-normal text-ink hover:bg-hover"
              >
                <span class="size-4 text-ink-muted [&_svg]:size-4">
                  <ChatsIcon />
                </span>
                <span class="w-full truncate">{t('browserTab.agentChat')}</span>
              </Dropdown.Trigger>
              <Dropdown.Content class="min-w-56">
                <Dropdown.Group>
                  <For
                    each={agentChoices()}
                    fallback={
                      <Dropdown.Item disabled>
                        {t('browserTab.agentChatNone')}
                      </Dropdown.Item>
                    }
                  >
                    {(agent) => (
                      <Dropdown.Item onSelect={() => startAgentChat(agent)}>
                        {agent.name}
                      </Dropdown.Item>
                    )}
                  </For>
                </Dropdown.Group>
              </Dropdown.Content>
            </Dropdown>
            <For each={tiles()}>
              {(block) => (
                <button
                  type="button"
                  data-new-tab-tile={block.blockName}
                  class="flex h-16 flex-col items-start justify-between rounded-lg border border-edge-muted p-2.5 text-left text-sm text-ink hover:bg-hover"
                  onClick={() => create(block)}
                >
                  <span class="size-4 text-ink-muted [&_svg]:size-4">
                    <Dynamic component={block.icon} />
                  </span>
                  <span class="w-full truncate">{block.label}</span>
                </button>
              )}
            </For>
          </div>
        </section>

        <section class="flex flex-col gap-1">
          <h2 class="px-1 pb-1 text-xs font-medium text-ink-muted">
            <Show
              when={search().trim()}
              fallback={t('browserTab.launcherSuggested')}
            >
              {t('browserTab.launcherResults')}
            </Show>
          </h2>
          <For
            each={shownFiles()}
            fallback={
              <Show when={!files.isLoading() && search().trim()}>
                <p class="px-1 text-sm text-ink-muted">
                  {t('browserTab.launcherNoResults')}
                </p>
              </Show>
            }
          >
            {(item) => (
              <button
                type="button"
                data-new-tab-file
                class="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-left text-sm text-ink hover:bg-hover"
                onClick={() => openFile(item)}
              >
                <span class="flex size-4 shrink-0 items-center [&_svg]:size-4">
                  <Entity.Icon entity={item.data} />
                </span>
                <span class="min-w-0 flex-1 truncate">
                  <Entity.Title entity={item.data} />
                </span>
              </button>
            )}
          </For>
        </section>
      </div>
    </div>
  );
}
