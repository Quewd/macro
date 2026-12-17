import {
  type Accessor,
  batch,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import type { Action } from '../core/controls';
import {
  AT_START,
  countdownAt,
  type Playback,
  positionAt,
  remainingMs,
  stepPosition,
  stopPosition,
  topsOf,
} from '../core/playback';
import { hasScript, parseScript } from '../core/script';
import {
  clampTo,
  RANGES,
  SPEED_STEP,
  type TeleprompterSettings,
} from '../core/settings';
import {
  lineAt,
  movePosition,
  rowHeight as rowHeightOf,
  type StageLayout,
  scrollVelocity,
} from '../core/stage';

const NO_LAYOUT: StageLayout = { tops: [], heights: [], end: 0 };
/** How often the time left and the current chapter are worked out. */
const PROGRESS_MS = 250;

/** Plays one script: the single place that knows where the text is. */
export function createPrompter(options: {
  settings: Accessor<TeleprompterSettings>;
  changeSettings: (patch: Partial<TeleprompterSettings>) => void;
}) {
  const { settings } = options;
  const [loaded, setLoaded] = createSignal<{ id?: string; text: string }>({
    text: '',
  });
  const [playback, setPlayback] = createSignal<Playback>(AT_START);
  const [layout, setLayout] = createSignal<StageLayout>(NO_LAYOUT);
  const [now, setNow] = createSignal(Date.now());

  const text = () => loaded().text;
  const script = createMemo(() => parseScript(text()));
  const rowHeight = () => rowHeightOf(settings());
  const velocity = () => scrollVelocity(settings());
  const position = (at: number) =>
    positionAt(playback(), velocity(), layout().end, at);

  const moveTo = (next: number) => {
    const at = Math.max(Date.now(), playback().at);
    setPlayback((current) => ({ ...current, position: next, at }));
  };

  /** Shows script `id`. The same one again keeps its place. */
  const load = (id: string | undefined, next: string) => {
    const same = loaded().id === id;
    if (same && text() === next) return;
    batch(() => {
      setLoaded({ id, text: next });
      if (!same) setPlayback(AT_START);
    });
  };

  /** A view laid the text out again: keep the same words in place. */
  const measured = (next: StageLayout) => {
    const previous = layout();
    const at = position(Date.now());
    batch(() => {
      setLayout(next);
      if (previous.tops.length > 0) moveTo(movePosition(previous, next, at));
    });
  };

  /** Speed and size count from now on, not for the text already read. */
  const change = (patch: Partial<TeleprompterSettings>) => {
    const at = position(Date.now());
    batch(() => {
      options.changeSettings(patch);
      moveTo(at);
    });
  };

  const pause = () => {
    const at = Date.now();
    setPlayback({ position: position(at), playing: false, at });
  };

  const play = (countdown: number = settings().countdown) => {
    if (!hasScript(text())) return;
    const at = Date.now();
    const from = position(at);
    setPlayback({
      // Playing again from the end means another take, from the top.
      position: layout().end > 0 && from >= layout().end ? 0 : from,
      playing: true,
      at: at + countdown * 1000,
    });
  };

  const chapterTops = () =>
    topsOf(
      layout(),
      script().chapters.map((chapter) => chapter.line)
    );

  const step = (direction: -1 | 1) =>
    moveTo(
      stepPosition({
        // One chapter is no place to jump between: step a few rows instead.
        chapterTops: script().chapters.length > 1 ? chapterTops() : [],
        position: position(Date.now()),
        direction,
        rowHeight: rowHeight(),
        end: layout().end,
      })
    );

  const stepRow = (direction: -1 | 1) => {
    const next = position(Date.now()) + direction * rowHeight();
    moveTo(clampTo({ min: 0, max: layout().end }, next));
  };

  const stepSpeed = (direction: -1 | 1) =>
    change({
      scrollSpeed: clampTo(
        RANGES.scrollSpeed,
        settings().scrollSpeed + direction * SPEED_STEP
      ),
    });

  const actions: Record<Action, () => void> = {
    toggle: () => (playback().playing ? pause() : play()),
    back: () => step(-1),
    forward: () => step(1),
    start: () => setPlayback({ ...AT_START, at: Date.now() }),
    rowBack: () => stepRow(-1),
    rowForward: () => stepRow(1),
    slower: () => stepSpeed(-1),
    faster: () => stepSpeed(1),
  };

  createEffect(() => {
    if (!playback().playing) {
      setNow(Date.now());
      return;
    }
    setNow(Date.now());
    const progress = setInterval(() => setNow(Date.now()), PROGRESS_MS);
    const { autoChapter, autoLoop } = settings();
    const { end } = layout();
    const started = Date.now();
    const stop = stopPosition(
      chapterTops(),
      position(Math.max(started, playback().at)),
      end,
      autoChapter
    );
    const left = remainingMs(playback(), velocity(), stop, started);
    const finish = setTimeout(() => {
      if (autoLoop && stop >= end && end > 0)
        return setPlayback({ position: 0, playing: true, at: Date.now() });
      const at = Date.now();
      setPlayback({ position: stop, playing: false, at });
    }, left);
    onCleanup(() => {
      clearInterval(progress);
      clearTimeout(finish);
    });
  });

  return {
    text,
    script,
    playback,
    velocity,
    load,
    measured,
    change,
    pause,
    play,
    moveTo,
    layout,
    positionNow: () => position(Date.now()),
    act: (action: Action) => actions[action](),
    jumpToChapter: (index: number) => moveTo(chapterTops()[index] ?? 0),
    countdown: () => countdownAt(playback(), now()),
    remaining: () => remainingMs(playback(), velocity(), layout().end, now()),
    /** The chapter on the reading line, or -1 before the first. */
    currentChapter: createMemo(() => {
      const line = lineAt(layout(), position(now()) + 1);
      return script().chapters.findLastIndex((chapter) => chapter.line <= line);
    }),
  };
}

export type Prompter = ReturnType<typeof createPrompter>;
