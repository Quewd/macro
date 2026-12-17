import { resolvedThemeColors } from '@app/features/theme/signals/themeSignals';
import { formatOklch } from '@app/features/theme/utils/colorUtil';
import { t } from '@app/lib/i18n';
import { COMPOSER_STORAGE_CLEARED } from '@core/auth/clear-composer-storage';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import PencilIcon from '@icon/system/regular/pencil-simple.svg';
import TrashIcon from '@icon/system/regular/trash-simple.svg';
import { makeEventListener } from '@solid-primitives/event-listener';
import { Button, confirmDialog, TextField } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import { ChapterList } from '../components/chapter-list';
import {
  PedalSettings,
  ScreenSettings,
  TextSettings,
} from '../components/prompter-settings';
import { PrompterStage } from '../components/prompter-stage';
import { orderDay, ScriptList } from '../components/script-list';
import { Transport } from '../components/transport';
import { type Action, pedalAction } from '../core/controls';
import { pickDisplay } from '../core/displays';
import { countWords, hasScript, scriptTitle } from '../core/script';
import {
  listScripts,
  type OrderScript,
  type ScriptItem,
  withoutEnded,
  withText,
} from '../core/script-list';
import { createDesktopEvents } from '../primitives/create-desktop-events';
import { createPrompter } from '../primitives/create-prompter';
import { createPrompterKeys } from '../primitives/create-prompter-keys';
import { createScreenLink } from '../primitives/create-screen-link';
import { createSavedTeleprompter } from '../primitives/saved-state';
import type { DesktopPrompter } from '../queries/desktop-bridge';

const SCREEN_PAGE = `${import.meta.env.BASE_URL}teleprompter-screen.html`;

/** The teleprompter: pick a script, run it, and drive the prompter window. */
export function TeleprompterView(props: {
  userId: string;
  orders: OrderScript[];
  /** Orders the client is reviewing, once the server has said. */
  delivered?: string[];
  /** Present in the desktop app, which can fill a display and read a pedal. */
  desktop?: DesktopPrompter;
}) {
  let page: HTMLDivElement | undefined;
  const saved = createSavedTeleprompter(props.userId, () =>
    toast.failure(t('teleprompter.notSaved'))
  );
  const [selectedId, setSelectedId] = createSignal<string>();
  const [editing, setEditing] = createSignal(false);
  const [pickedDisplay, setPickedDisplay] = createSignal<string>();

  const prompter = createPrompter({
    settings: saved.settings,
    changeSettings: (patch) =>
      saved.setSettings((current) => ({ ...current, ...patch })),
  });

  // The order on the prompter stays, also when it leaves the list.
  const [loaded, setLoaded] = createSignal<OrderScript>();
  const lists = createMemo(() => {
    const kept = loaded();
    const gone =
      kept && !props.orders.some((order) => order.orderId === kept.orderId);
    return listScripts(
      gone ? [...props.orders, kept] : props.orders,
      saved.drafts()
    );
  });
  const selected = createMemo<ScriptItem | undefined>(() => {
    const { orders, own } = lists();
    const all = [...orders, ...own];
    return all.find((item) => item.id === selectedId()) ?? all[0];
  });
  // Holds on to the first script too: a sooner order that arrives later must
  // not take its place.
  createEffect(() => {
    const item = selected();
    if (!item) return;
    setSelectedId(item.id);
    setLoaded(item.kind === 'order' ? item.order : undefined);
  });
  // A finished order takes its edited script with it, unless it is on the
  // prompter. One out for review keeps it: a client may still want changes.
  createEffect(() => {
    if (!props.delivered) return;
    const orderIds = new Set([
      ...props.orders.map((order) => order.orderId),
      ...props.delivered,
    ]);
    const kept = loaded();
    if (kept) orderIds.add(kept.orderId);
    saved.setDrafts((drafts) => withoutEnded(drafts, orderIds));
  });
  // A script never changes under someone reading it: what the server sends
  // while it plays is shown once it stops.
  createEffect(() => {
    if (prompter.playback().playing) return;
    prompter.load(selected()?.id, selected()?.text ?? '');
  });

  // The text on the prompter is the one from before the edit.
  const act = (action: Action) => {
    if (!editing()) prompter.act(action);
  };

  const link = createScreenLink({
    state: () => {
      const {
        speed,
        fontSize,
        mirrorX,
        mirrorY,
        readingLine,
        margin,
        highlight,
        marker,
        markerHeight,
      } = saved.settings();
      return {
        text: prompter.text(),
        speed,
        fontSize,
        mirrorX,
        mirrorY,
        readingLine,
        margin,
        highlight,
        marker,
        markerHeight,
        accent: formatOklch(resolvedThemeColors().accent),
        playback: prompter.playback(),
      };
    },
    onAction: act,
    onLeave: prompter.pause,
    closedByApp: props.desktop !== undefined,
    onExit: () => fireAndForget(closeScreen(), 'teleprompter-screen'),
  });

  createPrompterKeys(
    () => page,
    act,
    () => {
      if (!link.open()) return false;
      fireAndForget(closeScreen(), 'teleprompter-screen');
      return true;
    }
  );
  // Takes the keyboard from the button that opened this page, for pedals that
  // type keys.
  onMount(() => page?.focus({ preventScroll: true }));
  onCleanup(() => {
    if (link.open() && props.desktop)
      fireAndForget(props.desktop.close(), 'teleprompter-screen');
  });

  // Signing out takes the script down before the page itself is gone.
  makeEventListener(window, COMPOSER_STORAGE_CLEARED, () => {
    prompter.pause();
    if (link.open()) fireAndForget(closeScreen(), 'teleprompter-screen');
  });

  const pedalStatus = props.desktop
    ? createDesktopEvents(props.desktop, {
        press: (key) => {
          const action = pedalAction(saved.settings().pedal, key);
          if (action) act(action);
        },
        screenClosed: link.closed,
      })
    : undefined;

  const display = () =>
    pickDisplay(
      props.desktop?.displays() ?? [],
      pickedDisplay(),
      saved.settings().display
    );
  const chooseDisplay = (id: string) => {
    setPickedDisplay(id);
    const picked = display();
    if (picked && !picked.current)
      saved.setSettings((current) => ({
        ...current,
        display: { id: picked.id, name: picked.name },
      }));
    // An open window moves there.
    if (link.open()) fireAndForget(openScreen(), 'teleprompter-screen');
  };

  const openScreen = async () => {
    if (!props.desktop) {
      const opened = window.open(
        SCREEN_PAGE,
        'quewd-teleprompter',
        'popup,width=1280,height=720'
      );
      if (!opened) toast.failure(t('teleprompter.screenBlocked'));
      return;
    }
    const target = display();
    if (!target) return;
    const opened = await props.desktop.open(target.id);
    if (opened.isErr()) toast.failure(t('teleprompter.screenFailed'));
  };
  const closeScreen = async () => {
    if (!props.desktop) return link.close();
    const closed = await props.desktop.close();
    if (closed.isErr()) toast.failure(t('teleprompter.screenFailed'));
  };

  const select = (item: ScriptItem) => {
    prompter.pause();
    setSelectedId(item.id);
    setEditing(false);
  };
  const create = () => {
    const script = { id: crypto.randomUUID(), text: '' };
    prompter.pause();
    saved.setDrafts((drafts) => ({ ...drafts, own: [script, ...drafts.own] }));
    setSelectedId(script.id);
    setEditing(true);
  };
  const edit = (item: ScriptItem, text: string) =>
    saved.setDrafts((drafts) => withText(drafts, item, text));
  const remove = async (item: ScriptItem) => {
    const confirmed = await confirmDialog({
      title: t('teleprompter.deleteTitle'),
      body: t('teleprompter.deleteBody'),
      confirmLabel: t('teleprompter.delete'),
      tone: 'danger',
    });
    if (!confirmed) return;
    saved.setDrafts((drafts) => ({
      ...drafts,
      own: drafts.own.filter((script) => script.id !== item.id),
    }));
    setEditing(false);
  };

  const name = (item: ScriptItem) =>
    item.kind === 'order'
      ? item.order.clientName
      : (scriptTitle(item.text) ?? t('teleprompter.untitled'));
  const detail = (item: ScriptItem) => {
    const words = t('teleprompter.words', { count: countWords(item.text) });
    return item.kind === 'order'
      ? `${item.order.title} · ${orderDay(item.order)} · ${words}`
      : words;
  };

  return (
    <div
      ref={page}
      tabIndex={-1}
      class="@container outline-none size-full overflow-y-auto bg-panel touch:pt-(--mobile-content-inset-top) touch:pb-(--mobile-content-inset-bottom)"
      data-testid="teleprompter"
    >
      <div class="mx-auto flex max-w-[1500px] flex-col gap-6 p-4 @4xl:grid @4xl:grid-cols-[17rem_minmax(0,1fr)] @4xl:p-6">
        <div class="order-2 @4xl:order-none @4xl:row-span-2">
          <ScriptList
            orders={lists().orders}
            own={lists().own}
            selectedId={selected()?.id}
            onSelect={select}
            onCreate={create}
          />
        </div>
        <main class="flex min-w-0 flex-col gap-4">
          <Show
            when={selected()}
            fallback={
              <h1 class="font-semibold text-ink text-xl">
                {t('teleprompter.title')}
              </h1>
            }
          >
            {(item) => (
              <header class="flex min-h-9 items-center gap-2">
                <div class="flex min-w-0 flex-1 flex-col">
                  <h1 class="truncate font-semibold text-ink text-lg">
                    {name(item())}
                  </h1>
                  <p class="truncate text-ink-muted text-sm">
                    {detail(item())}
                  </p>
                </div>
                <Show when={item().kind === 'own'}>
                  <Button
                    variant="danger-ghost"
                    size="icon-md"
                    aria-label={t('teleprompter.delete')}
                    tooltip={t('teleprompter.delete')}
                    onClick={() =>
                      fireAndForget(remove(item()), 'teleprompter-delete')
                    }
                  >
                    <TrashIcon class="size-4" />
                  </Button>
                </Show>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    prompter.pause();
                    setEditing((open) => !open);
                  }}
                  data-testid="edit-script"
                >
                  <Show when={!editing()}>
                    <PencilIcon class="size-4" />
                  </Show>
                  {editing() ? t('teleprompter.done') : t('teleprompter.edit')}
                </Button>
              </header>
            )}
          </Show>
          <div class="flex flex-col gap-4 @5xl:flex-row">
            <div class="flex min-w-0 flex-1 flex-col gap-3">
              <Show
                when={editing() && selected()}
                fallback={
                  <div class="relative aspect-video overflow-hidden rounded-xl border border-edge-muted">
                    <PrompterStage
                      lines={prompter.script().lines}
                      fontSize={saved.settings().fontSize}
                      readingLine={saved.settings().readingLine}
                      margin={saved.settings().margin}
                      highlight={saved.settings().highlight}
                      marker={saved.settings().marker}
                      markerHeight={saved.settings().markerHeight}
                      velocity={prompter.velocity()}
                      playback={prompter.playback()}
                      onMeasure={prompter.measured}
                    />
                    <Show when={!hasScript(prompter.text())}>
                      <p class="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[white]/70">
                        {selected()?.kind === 'order'
                          ? t('teleprompter.orderWithoutScript')
                          : t('teleprompter.emptyScript')}
                      </p>
                    </Show>
                  </div>
                }
              >
                {(item) => (
                  <div class="flex flex-col gap-2">
                    <TextField
                      value={item().text}
                      onChange={(text) => edit(item(), text)}
                    >
                      <TextField.TextArea
                        aria-label={t('teleprompter.script')}
                        class="h-[28rem] resize-y"
                        placeholder={t('teleprompter.pasteScript')}
                        data-testid="script-text"
                      />
                    </TextField>
                    <div class="flex items-center gap-3 text-ink-muted text-xs">
                      <span>{t('teleprompter.editHint')}</span>
                      <Show
                        when={(() => {
                          const current = item();
                          return current.kind === 'order' && current.edited
                            ? current
                            : undefined;
                        })()}
                      >
                        {(order) => (
                          <Button
                            variant="link"
                            size="sm"
                            onClick={() => edit(order(), order().order.brief)}
                          >
                            {t('teleprompter.useOriginal')}
                          </Button>
                        )}
                      </Show>
                    </div>
                  </div>
                )}
              </Show>
              <Transport
                playing={prompter.playback().playing}
                disabled={!hasScript(prompter.text()) || editing()}
                remainingMs={prompter.remaining()}
                onAction={prompter.act}
              />
            </div>
            <Show when={prompter.script().chapters.length > 0}>
              <div class="flex max-h-72 shrink-0 flex-col @5xl:max-h-[28rem] @5xl:w-60">
                <ChapterList
                  chapters={prompter.script().chapters}
                  current={prompter.currentChapter()}
                  onJump={prompter.jumpToChapter}
                />
              </div>
            </Show>
          </div>
        </main>
        <div class="order-3 grid content-start gap-6 @4xl:order-none @5xl:grid-cols-2">
          <TextSettings
            settings={saved.settings()}
            onChange={prompter.change}
          />
          <ScreenSettings
            settings={saved.settings()}
            onChange={prompter.change}
            displays={props.desktop?.displays()}
            displayId={display()?.id}
            onDisplay={chooseDisplay}
            open={link.open()}
            onOpen={() => fireAndForget(openScreen(), 'teleprompter-screen')}
            onClose={() => fireAndForget(closeScreen(), 'teleprompter-screen')}
          />
          <PedalSettings
            pedal={saved.settings().pedal}
            onChange={(pedal) => prompter.change({ pedal })}
            status={pedalStatus?.()}
          />
        </div>
      </div>
    </div>
  );
}
