import { t } from '@app/lib/i18n';
import { COMPOSER_STORAGE_CLEARED } from '@core/auth/clear-composer-storage';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { makeEventListener } from '@solid-primitives/event-listener';
import { confirmDialog } from '@ui';
import { cn } from '@ui/utils/classname';
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import {
  CameraSections,
  CameraViewer,
  NEUTRAL_PICTURE,
} from '../components/camera';
import { ChapterEditor } from '../components/chapter-editor';
import { PALETTE, Section } from '../components/controls';
import {
  AppearanceSection,
  DisplaySection,
  OverlaySection,
  PedalSection,
  ScrollingSection,
} from '../components/prompter-panel';
import { PrompterStage } from '../components/prompter-stage';
import { ScriptPicker } from '../components/script-picker';
import { Transport } from '../components/transport';
import { type Action, pedalAction } from '../core/controls';
import { pickDisplay } from '../core/displays';
import { hasScript } from '../core/script';
import {
  listScripts,
  type OrderScript,
  type ScriptItem,
  withoutEnded,
  withText,
} from '../core/script-list';
import { Look, type TeleprompterSettings } from '../core/settings';
import { rowHeight } from '../core/stage';
import { positionOfWord, scriptWords, wordAt } from '../core/voice';
import { createCamera } from '../primitives/create-camera';
import { createDesktopEvents } from '../primitives/create-desktop-events';
import { createPrompter } from '../primitives/create-prompter';
import { createPrompterKeys } from '../primitives/create-prompter-keys';
import { createScreenLink } from '../primitives/create-screen-link';
import { createVoiceSync } from '../primitives/create-voice-sync';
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
  const [panel, setPanel] = createSignal(true);
  const camera = createCamera();
  const [picture, setPicture] = createSignal(NEUTRAL_PICTURE);
  const [preview, setPreview] = createSignal(false);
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

  const settings = () => saved.settings();
  const look = createMemo(() => Look.parse(settings()));

  const words = createMemo(() => scriptWords(prompter.script().lines));
  const voice = createVoiceSync({
    heard: (heard) => {
      const layout = prompter.layout();
      const row = rowHeight(look());
      const from = wordAt(words(), layout, positionNow(), row);
      const next = voice.follow(words(), heard, from);
      const word = words()[Math.min(next, words().length - 1)];
      if (next !== from && word)
        prompter.moveTo(
          Math.max(positionNow(), positionOfWord(word, layout, row))
        );
    },
    speaking: (now) => {
      if (!now) return prompter.pause();
      // Talking after the last line is not another take.
      const { end } = prompter.layout();
      if (end === 0 || positionNow() < end) prompter.play(0);
    },
  });
  const listening = () =>
    voice.status() === 'words' || voice.status() === 'level';
  const positionNow = () => prompter.positionNow();
  const running = () =>
    settings().mode === 'voice' ? listening() : prompter.playback().playing;

  const stop = () => {
    voice.stop();
    prompter.pause();
  };
  const toggle = () => {
    if (!link.open()) setPreview(true);
    if (settings().mode !== 'voice') return prompter.act('toggle');
    if (!listening()) return voice.start();
    stop();
  };
  const act = (action: Action) => {
    // A pedal pressed while a chapter has the cursor leaves the typing.
    if (document.activeElement instanceof HTMLTextAreaElement)
      document.activeElement.blur();
    if (action === 'toggle') return toggle();
    prompter.act(action);
  };
  const setMode = (mode: TeleprompterSettings['mode']) => {
    if (mode === settings().mode) return;
    stop();
    prompter.change({ mode });
  };

  const link = createScreenLink({
    state: () => ({
      text: prompter.text(),
      look: look(),
      playback: prompter.playback(),
    }),
    onAction: act,
    onLeave: stop,
    closedByApp: props.desktop !== undefined,
    onExit: () => fireAndForget(closeScreen(), 'teleprompter-screen'),
  });
  // The window shows the script, so the preview here makes room for it.
  createEffect(
    on(link.open, (open) => open && setPreview(false), { defer: true })
  );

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
  onMount(() => {
    page?.focus({ preventScroll: true });
    fireAndForget(camera.start(), 'teleprompter-camera');
  });
  onCleanup(() => {
    if (link.open() && props.desktop)
      fireAndForget(props.desktop.close(), 'teleprompter-screen');
  });

  // Signing out takes the script down before the page itself is gone.
  makeEventListener(window, COMPOSER_STORAGE_CLEARED, () => {
    stop();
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

  /** The selected order, when its script was changed here. */
  const original = () => {
    const item = selected();
    return item?.kind === 'order' && item.edited ? item : undefined;
  };

  const select = (item: ScriptItem) => {
    stop();
    setSelectedId(item.id);
  };
  const create = () => {
    const script = { id: crypto.randomUUID(), text: '' };
    stop();
    saved.setDrafts((drafts) => ({ ...drafts, own: [script, ...drafts.own] }));
    setSelectedId(script.id);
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
    // It must not scroll on once it is gone.
    if (item.id === selected()?.id) stop();
    saved.setDrafts((drafts) => ({
      ...drafts,
      own: drafts.own.filter((script) => script.id !== item.id),
    }));
  };

  return (
    <div
      ref={page}
      tabIndex={-1}
      class="@container flex size-full flex-col overflow-hidden bg-(--tp-bg) text-(--tp-ink) outline-none touch:pt-(--mobile-content-inset-top) touch:pb-(--mobile-content-inset-bottom)"
      style={PALETTE}
      data-testid="teleprompter"
    >
      {/* One screen: camera, script and controls, never one at a time. */}
      <div class="flex min-h-0 flex-1 flex-col @3xl:flex-row">
        <aside
          class={cn(
            'order-last h-[34%] w-full shrink-0 flex-col gap-2 overflow-y-auto p-2 @3xl:order-first @3xl:h-auto @3xl:w-[20rem]',
            panel() ? 'flex' : 'hidden'
          )}
          data-testid="controls"
        >
          <DisplaySection
            settings={settings()}
            onChange={prompter.change}
            displays={props.desktop?.displays()}
            displayId={display()?.id}
            onDisplay={chooseDisplay}
            open={link.open()}
            onPower={(on) =>
              fireAndForget(
                on ? openScreen() : closeScreen(),
                'teleprompter-screen'
              )
            }
          />
          <Section title={t('teleprompter.content')}>
            <ScriptPicker
              orders={lists().orders}
              own={lists().own}
              selected={selected()}
              onSelect={select}
              onCreate={create}
              onRemove={(item) =>
                fireAndForget(remove(item), 'teleprompter-delete')
              }
            />
          </Section>
          <AppearanceSection settings={settings()} onChange={prompter.change} />
          <ScrollingSection
            settings={settings()}
            onChange={prompter.change}
            voice={voice.status()}
            onMode={setMode}
          />
          <OverlaySection settings={settings()} onChange={prompter.change} />
          <PedalSection
            pedal={settings().pedal}
            onChange={(pedal) => prompter.change({ pedal })}
            status={pedalStatus?.()}
          />
          <CameraSections
            camera={camera}
            picture={picture()}
            onPicture={setPicture}
          />
        </aside>
        <main class="flex min-h-0 min-w-0 flex-1 flex-col">
          <div class="flex h-[26%] shrink-0 gap-px @3xl:h-[40%]">
            <CameraViewer camera={camera} picture={picture()} class="flex-1" />
            <div
              class={cn(
                'relative min-w-0 overflow-hidden bg-[black]',
                preview() ? 'flex-1' : 'w-0'
              )}
              data-testid="preview"
            >
              <PrompterStage
                lines={prompter.script().lines}
                look={look()}
                velocity={prompter.velocity()}
                playback={prompter.playback()}
                onMeasure={prompter.measured}
              />
            </div>
          </div>
          <button
            type="button"
            aria-label={t('teleprompter.preview')}
            aria-expanded={preview()}
            title={t('teleprompter.preview')}
            onClick={() => setPreview((open) => !open)}
            class="flex h-4 shrink-0 items-center justify-center bg-(--tp-panel) outline-none focus-visible:ring-2 focus-visible:ring-(--tp-blue)"
          >
            <span class="h-1.5 w-12 rounded-full border border-(--tp-muted)" />
          </button>
          <Show when={original()}>
            {(order) => (
              <button
                type="button"
                class="shrink-0 self-end px-3 py-1 text-(--tp-blue) text-xs underline"
                onClick={() => edit(order(), order().order.brief)}
              >
                {t('teleprompter.useOriginal')}
              </button>
            )}
          </Show>
          <div class="min-h-0 flex-1 overflow-y-auto bg-(--tp-panel) px-3 py-2">
            <Show
              when={selected()}
              fallback={
                <p class="text-(--tp-muted) text-sm">
                  {t('teleprompter.emptyScript')}
                </p>
              }
            >
              {(item) => (
                <>
                  <Show
                    when={item().kind === 'order' && !hasScript(item().text)}
                  >
                    <p class="pb-2 text-(--tp-muted) text-sm">
                      {t('teleprompter.orderWithoutScript')}
                    </p>
                  </Show>
                  <ChapterEditor
                    id={item().id}
                    text={item().text}
                    current={prompter.currentChapter()}
                    textSize={settings().editorSize}
                    onChange={(text) => edit(item(), text)}
                    onJump={prompter.jumpToChapter}
                  />
                </>
              )}
            </Show>
          </div>
          <Transport
            playing={running()}
            disabled={!hasScript(prompter.text())}
            remainingMs={prompter.remaining()}
            editorSize={settings().editorSize}
            onEditorSize={(editorSize) =>
              saved.setSettings((current) => ({ ...current, editorSize }))
            }
            voice={settings().mode === 'voice'}
            onVoice={(on) => setMode(on ? 'voice' : 'constant')}
            onAction={act}
            onPanel={() => setPanel((shown) => !shown)}
          />
        </main>
      </div>
    </div>
  );
}
