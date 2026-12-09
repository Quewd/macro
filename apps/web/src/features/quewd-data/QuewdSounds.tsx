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
      class="flex items-center gap-2 py-1"
      classList={{ 'opacity-50': !props.sound.available }}
      draggable={props.sound.available}
      data-quewd-sound={props.sound.id}
      onDragStart={(e) => {
        // Dropped on a doc or canvas it is a link to the original, not a copy.
        e.dataTransfer?.setData('text/uri-list', url());
        e.dataTransfer?.setData('text/plain', url());
        e.dataTransfer?.setData(
          'application/x-quewd-sound',
          JSON.stringify({ id: props.sound.id, name: props.sound.name, url: url() })
        );
      }}
    >
      <button
        type="button"
        disabled={!props.sound.available}
        onClick={props.onToggle}
        aria-label={props.playing ? 'Stop' : 'Play'}
        data-quewd-play=""
      >
        {props.playing ? '■' : '▶'}
      </button>
      <span class="min-w-0 flex-1 truncate" title={props.sound.name}>
        {props.sound.name}
        <span class="ml-2 opacity-60">{props.sound.folder}</span>
      </span>
      <span class="opacity-60">{formatSize(props.sound.sizeBytes)}</span>
      <Show when={!props.sound.available}>
        <span class="opacity-60">In iCloud, not on this Mac yet</span>
      </Show>
      <Show when={props.failed}>
        <span class="text-red-500">Could not play</span>
      </Show>
      <Show when={props.sound.available}>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(url())}>
          Copy link
        </button>
        <a href={url()} download={`${props.sound.name}.wav`}>
          Download
        </a>
      </Show>
    </li>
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
  const folders = () => packs()?.packs.find((p) => p.name === library())?.folders ?? [];
  return (
    <section data-quewd-sounds="">
      <header class="flex items-center gap-2">
        <h2>Sounds</h2>
        <input
          type="search"
          placeholder="Search sounds"
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          data-quewd-sounds-search=""
        />
      </header>
      <div class="flex flex-wrap gap-1 py-1" data-quewd-packs="">
        <button type="button" onClick={() => { setLibrary(undefined); setFolder(undefined); }}>
          All
        </button>
        <For each={packs()?.packs ?? []}>
          {(p) => (
            <button
              type="button"
              onClick={() => { setLibrary(p.name); setFolder(undefined); }}
              data-quewd-pack={p.name}
            >
              {p.name} ({p.count})
            </button>
          )}
        </For>
      </div>
      <Show when={folders().length > 0}>
        <div class="flex flex-wrap gap-1 py-1" data-quewd-folders="">
          <For each={folders()}>
            {(f) => (
              <button type="button" onClick={() => setFolder(f.name)}>
                {f.name} ({f.count})
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show when={!results.error} fallback={<p>Sound library is not running on this Mac.</p>}>
        <Show when={results()} fallback={<p>Loading</p>}>
          {(r) => (
            <>
              <p class="opacity-60">{r().total} sounds</p>
              <ul>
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
            </>
          )}
        </Show>
      </Show>
    </section>
  );
}
