import CopyIcon from '@icon/system/regular/copy.svg';
import DotsIcon from '@icon/system/regular/dots-three.svg';
import DownloadIcon from '@icon/system/regular/download-simple.svg';
import MagnifyingGlassIcon from '@icon/system/regular/magnifying-glass.svg';
import PlayIcon from '@icon/system/regular/play.svg';
import StopIcon from '@icon/system/regular/stop.svg';
import { Badge, Button, Dropdown, Input } from '@ui';
import {
  createEffect,
  createResource,
  createSignal,
  For,
  onCleanup,
  Show,
} from 'solid-js';
import {
  formatSize,
  listPacks,
  listSounds,
  type Sound,
  soundFileUrl,
} from './sounds-api';

/** One player for the whole list: starting a sound stops the last one. */
function createPlayer() {
  const audio = typeof Audio === 'undefined' ? undefined : new Audio();
  const [playing, setPlaying] = createSignal<number | null>(null);
  const [failed, setFailed] = createSignal<number | null>(null);
  if (audio) {
    audio.preload = 'none';
    audio.onended = () => setPlaying(null);
    audio.onerror = () => {
      setFailed(playing());
      setPlaying(null);
    };
  }
  onCleanup(() => audio?.pause());
  return {
    playing,
    failed,
    toggle(sound: Sound) {
      if (!audio || !sound.available) return;
      if (playing() === sound.id) {
        audio.pause();
        setPlaying(null);
        return;
      }
      setFailed(null);
      audio.src = soundFileUrl(sound.id);
      setPlaying(sound.id);
      void audio.play().catch(() => {
        setFailed(sound.id);
        setPlaying(null);
      });
    },
  };
}

function SoundRow(props: {
  sound: Sound;
  playing: boolean;
  failed: boolean;
  onToggle: () => void;
}) {
  const url = () => soundFileUrl(props.sound.id);
  return (
    <li
      class="group flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm text-ink hover:bg-hover"
      classList={{ 'opacity-50': !props.sound.available }}
      draggable={props.sound.available}
      data-quewd-sound={props.sound.id}
      onDragStart={(e) => {
        // Dropped on a doc or canvas it is a link to the original, not a copy.
        e.dataTransfer?.setData('text/uri-list', url());
        e.dataTransfer?.setData('text/plain', url());
        e.dataTransfer?.setData(
          'application/x-quewd-sound',
          JSON.stringify({
            id: props.sound.id,
            name: props.sound.name,
            url: url(),
          })
        );
      }}
    >
      <Button
        variant={props.playing ? 'primary' : 'secondary'}
        size="icon-md"
        disabled={!props.sound.available}
        onClick={props.onToggle}
        aria-label={props.playing ? 'Stop' : 'Play'}
        data-quewd-play=""
      >
        {props.playing ? (
          <StopIcon class="size-4" />
        ) : (
          <PlayIcon class="size-4" />
        )}
      </Button>
      <span class="min-w-0 flex-1">
        <span class="block truncate" title={props.sound.name}>
          {props.sound.name}
        </span>
        <span class="block truncate text-xs text-ink-muted">
          {props.sound.folder}
        </span>
      </span>
      <Show when={!props.sound.available}>
        <Badge variant="outline" size="xs">
          In iCloud
        </Badge>
      </Show>
      <Show when={props.failed}>
        <Badge variant="outline" size="xs" class="text-failure">
          Couldn’t play
        </Badge>
      </Show>
      <span class="w-16 shrink-0 text-right text-xs text-ink-muted">
        {formatSize(props.sound.sizeBytes)}
      </span>
      <Show when={props.sound.available}>
        <Dropdown placement="bottom-end">
          <Dropdown.Trigger
            size="icon-md"
            variant="ghost"
            aria-label="More"
            data-quewd-more=""
          >
            <DotsIcon class="size-4" />
          </Dropdown.Trigger>
          <Dropdown.Content class="min-w-40">
            <Dropdown.Item
              onSelect={() => void navigator.clipboard?.writeText(url())}
            >
              <CopyIcon class="size-4" />
              <span>Copy link</span>
            </Dropdown.Item>
            <Dropdown.Item
              onSelect={() => {
                const a = document.createElement('a');
                a.href = url();
                a.download = `${props.sound.name}.wav`;
                a.click();
              }}
            >
              <DownloadIcon class="size-4" />
              <span>Download</span>
            </Dropdown.Item>
          </Dropdown.Content>
        </Dropdown>
      </Show>
    </li>
  );
}

function Chip(props: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
  attr?: string;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      data-quewd-pack={props.attr}
      aria-pressed={props.active}
      class="rounded-full"
    >
      <Badge variant={props.active ? 'accent' : 'outline'} size="md">
        {props.label}
        <Show when={props.count !== undefined}>
          <span class="ml-1 opacity-60">{props.count}</span>
        </Show>
      </Badge>
    </button>
  );
}

/**
 * Sounds: the owned SFX library, by pack and folder, searched by name, click to
 * preview, drag out or copy the link. Linked by reference; nothing is copied.
 */
export function QuewdSounds() {
  const [query, setQuery] = createSignal('');
  const [debounced, setDebounced] = createSignal('');
  const [library, setLibrary] = createSignal<string | undefined>();
  const [folder, setFolder] = createSignal<string | undefined>();
  createEffect(() => {
    const q = query();
    const t = setTimeout(() => setDebounced(q), 200);
    onCleanup(() => clearTimeout(t));
  });
  const [packs] = createResource(listPacks);
  const [results] = createResource(
    () => ({ q: debounced(), library: library(), folder: folder() }),
    listSounds
  );
  const player = createPlayer();
  const folders = () =>
    packs()?.packs.find((p) => p.name === library())?.folders ?? [];
  return (
    <section
      data-quewd-sounds=""
      class="flex h-full min-h-0 flex-col gap-3 p-4 text-ink"
    >
      <header class="flex items-center gap-3">
        <h2 class="text-base font-medium">Sounds</h2>
        <span class="text-xs text-ink-muted">
          {/* Guard on error: reading results() in an errored resource throws,
              which would crash the whole screen past the handled fallback. */}
          <Show when={!results.error && results()}>
            {(r) => `${r().total} sounds`}
          </Show>
        </span>
        <div class="relative ml-auto w-full max-w-72">
          <MagnifyingGlassIcon class="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            type="search"
            class="pl-8"
            placeholder="Search sounds"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
            data-quewd-sounds-search=""
          />
        </div>
      </header>
      <div class="flex flex-wrap gap-1.5" data-quewd-packs="">
        <Chip
          label="All"
          active={!library()}
          onClick={() => {
            setLibrary(undefined);
            setFolder(undefined);
          }}
        />
        <For each={packs()?.packs ?? []}>
          {(p) => (
            <Chip
              label={p.name}
              count={p.count}
              attr={p.name}
              active={library() === p.name}
              onClick={() => {
                setLibrary(p.name);
                setFolder(undefined);
              }}
            />
          )}
        </For>
      </div>
      <Show when={folders().length > 0}>
        <div class="flex flex-wrap gap-1.5" data-quewd-folders="">
          <For each={folders()}>
            {(f) => (
              <Chip
                label={f.name}
                count={f.count}
                active={folder() === f.name}
                onClick={() =>
                  setFolder(folder() === f.name ? undefined : f.name)
                }
              />
            )}
          </For>
        </div>
      </Show>
      <Show
        when={!results.error}
        fallback={
          <p class="text-sm text-ink-muted">
            Sound library is not running on this Mac.
          </p>
        }
      >
        <Show
          when={results()}
          fallback={<p class="text-sm text-ink-muted">Loading</p>}
        >
          {(r) => (
            <ul class="min-h-0 flex-1 overflow-y-auto">
              <For each={r().items}>
                {(s) => (
                  <SoundRow
                    sound={s}
                    playing={player.playing() === s.id}
                    failed={player.failed() === s.id}
                    onToggle={() => player.toggle(s)}
                  />
                )}
              </For>
            </ul>
          )}
        </Show>
      </Show>
    </section>
  );
}
