import { t } from '@app/lib/i18n';
import { debouncedDependent } from '@core/util/debounce';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretIcon from '@icon/system/regular/caret-down.svg';
import ClockIcon from '@icon/system/regular/clock-counter-clockwise.svg';
import FolderIcon from '@icon/system/regular/folder-simple.svg';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import CloseIcon from '@icon/system/regular/x.svg';
import { useQuery } from '@tanstack/solid-query';
import { cn, Dropdown } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  Show,
} from 'solid-js';
import {
  clearSearchFilters,
  forgetSearch,
  passesWhen,
  recentSearches,
  rememberSearch,
  SEARCH_WHEN,
  type SearchWhen,
  searchOwnedByMe,
  searchType,
  searchWhen,
  setSearchOwnedByMe,
  setSearchSubmitted,
  setSearchType,
  setSearchWhen,
} from './assets-search-state';
import {
  QUEWD_SEARCH_TYPES,
  type QuewdSearchHit,
  type QuewdSearchType,
  quewdDrive,
} from './drive-api';
import { searchesLibrary } from './imported-search';
import { toFile } from './model';
import { openQuewdFile } from './open-file';
import { openQuewdFolder, setAssetsFoldersOpen } from './sounds-open';

/** Words rest this long before the suggestions ask the library. */
const SUGGEST_MS = 150;
/** Suggestions drawn under the box. */
const SUGGEST_MAX = 6;

const TYPE_LABEL = {
  video: 'drive.searchTypeVideo',
  image: 'drive.searchTypeImage',
  audio: 'drive.searchTypeAudio',
  document: 'drive.searchTypeDocument',
  folder: 'drive.searchTypeFolder',
} as const satisfies Record<QuewdSearchType, string>;

const WHEN_LABEL = {
  day: 'drive.searchDateDay',
  week: 'drive.searchDateWeek',
  month: 'drive.searchDateMonth',
  year: 'drive.searchDateYear',
} as const satisfies Record<SearchWhen, string>;

const hitName = (hit: QuewdSearchHit) =>
  typeof hit.metadata.name === 'string' ? hit.metadata.name : hit.quewdId;

const hitPlace = (hit: QuewdSearchHit) => {
  const path = hit.path ?? '';
  const where =
    hit.kind === 'folder' ? path.split('/').slice(0, -1).join('/') : path;
  return where.split('/').filter(Boolean).join(' / ');
};

/** An item uploaded or made in the app that matches the typed words. */
export type NativeHit = { id: string; name: string; isFolder: boolean };

type Suggestion =
  | { kind: 'recent'; query: string }
  | { kind: 'native'; hit: NativeHit }
  | { kind: 'hit'; hit: QuewdSearchHit };

/** A filter chip: a menu of choices that reads "Type: Videos" once one is set. */
function FilterChip<V extends string>(props: {
  label: string;
  value: V | undefined;
  options: { value: V; label: string }[];
  onChange: (value: V | undefined) => void;
  name: string;
}) {
  const chosen = () => props.options.find((o) => o.value === props.value);
  return (
    <Dropdown placement="bottom-start">
      <Dropdown.Trigger
        data-assets-search-chip={props.name}
        aria-pressed={Boolean(chosen())}
        class={cn(
          'flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-edge-muted px-3 text-xs text-ink-muted transition-colors not-touch:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent',
          chosen() && 'border-accent bg-accent/15 text-ink'
        )}
      >
        <span>
          {chosen()
            ? t('drive.searchFilterChip', {
                filter: props.label,
                value: chosen()!.label,
              })
            : props.label}
        </span>
        <CaretIcon class="size-3" aria-hidden="true" />
      </Dropdown.Trigger>
      <Dropdown.Content class="min-w-44">
        <Dropdown.RadioGroup
          value={props.value ?? ''}
          onChange={(value) =>
            props.onChange(value === '' ? undefined : (value as V))
          }
        >
          <Dropdown.RadioItem value="" closeOnSelect>
            <span class="flex-1">{t('drive.searchFilterAny')}</span>
          </Dropdown.RadioItem>
          <For each={props.options}>
            {(option) => (
              <Dropdown.RadioItem value={option.value} closeOnSelect>
                <span class="flex-1">{option.label}</span>
              </Dropdown.RadioItem>
            )}
          </For>
        </Dropdown.RadioGroup>
      </Dropdown.Content>
    </Dropdown>
  );
}

/** Whether a menu or popover opened from the panel (a chip's choices) holds the node. */
function inLayer(node: Node | null) {
  return (
    node instanceof Element &&
    node.closest('[data-kb-popper-content-wrapper], [role="menu"]') !== null
  );
}

/**
 * The one search of Assets, under the path at the top of the page, as in
 * Google Drive: a click in the box opens a panel under it with the Type,
 * Owner and Date chips and the recent searches; typing fills the panel with
 * matching names and leaves the page alone; Enter (or "All results") shows
 * every match in the full window, a suggestion opens that item, Escape or the
 * clear button goes back to the folder. In Trash and Starred the same box
 * filters their own lists as you type.
 */
export function AssetsSearchBar(props: {
  /** What is searched now: the words the results show. */
  value: string;
  onCommit: (query: string) => void;
  /** Filters the page's own list as you type instead of offering a menu. */
  live?: boolean;
  placeholder: string;
  registerFocus?: (focus: () => void) => void;
  onNavigate?: () => void;
  /** No padding of its own, for a bar that already spaces it (the phone). */
  flush?: boolean;
  /** The app's own items whose names match the typed words, and how to open one. */
  native?: {
    hits: (query: string) => NativeHit[];
    open: (id: string) => void;
    /** Sends the words being typed to the app's own search, for `hits`. */
    suggest?: (query: string) => void;
  };
}) {
  const [draft, setDraft] = createSignal(props.value);
  const [open, setOpen] = createSignal(false);
  const [active, setActive] = createSignal(-1);
  let input: HTMLInputElement | undefined;
  let root: HTMLDivElement | undefined;

  // Cleared or replaced from elsewhere (a folder opened from the results).
  createEffect(
    on(
      () => props.value,
      (value) => {
        // The typing itself comes back here, trimmed: keep the spaces typed.
        if (value === draft().trim()) return;
        setDraft(value);
        if (!value) setSearchSubmitted(false);
      },
      { defer: true }
    )
  );
  props.registerFocus?.(() => {
    input?.focus();
    input?.select();
  });

  const settled = debouncedDependent(() => draft().trim(), SUGGEST_MS);
  const asking = () => !props.live && open() && searchesLibrary(settled());
  const suggest = useQuery(() => ({
    queryKey: ['quewd', 'search', settled(), searchType() ?? ''],
    queryFn: () => quewdDrive().search(settled(), searchType()),
    enabled: asking(),
    staleTime: 30_000,
  }));

  const rows = createMemo<Suggestion[]>(() => {
    const word = draft().trim();
    const lower = word.toLowerCase();
    const recents = recentSearches()
      .filter((r) => r.toLowerCase().includes(lower) && r !== word)
      .slice(0, 4)
      .map((query): Suggestion => ({ kind: 'recent', query }));
    if (!searchesLibrary(word)) return recents;
    const own = (props.native?.hits(word) ?? [])
      .slice(0, SUGGEST_MAX)
      .map((hit): Suggestion => ({ kind: 'native', hit }));
    const hits = (suggest.data?.results ?? [])
      .filter((hit) => passesWhen(hit, searchWhen()))
      .slice(0, SUGGEST_MAX)
      .map((hit): Suggestion => ({ kind: 'hit', hit }));
    return [...recents, ...own, ...hits];
  });
  /** The panel opens on a click in the box, before anything is typed. */
  const panelOpen = () => !props.live && open();
  const reopen = () => {
    if (open()) return;
    setOpen(true);
    if (!props.live) props.native?.suggest?.(draft());
  };

  const close = () => {
    setOpen(false);
    setActive(-1);
    props.native?.suggest?.('');
  };
  const commit = (query: string) => {
    const word = query.trim();
    setDraft(word);
    close();
    setSearchSubmitted(searchesLibrary(word));
    props.onCommit(word);
    if (searchesLibrary(word)) rememberSearch(word);
  };
  const clear = () => {
    setDraft('');
    close();
    clearSearchFilters();
    setSearchSubmitted(false);
    props.onCommit('');
    input?.focus();
  };
  const pick = (row: Suggestion) => {
    if (row.kind === 'native') {
      rememberSearch(draft());
      close();
      props.native?.open(row.hit.id);
      return;
    }
    if (row.kind !== 'hit') return commit(row.query);
    const { hit } = row;
    rememberSearch(draft());
    close();
    if (hit.kind === 'folder') {
      openQuewdFolder(hit.quewdId);
      setAssetsFoldersOpen(true);
      setDraft('');
      setSearchSubmitted(false);
      props.onCommit('');
      props.onNavigate?.();
      return;
    }
    fireAndForget(
      openQuewdFile(toFile({ ...hit, kind: 'file' }), []),
      'assets-search-suggestion'
    );
  };

  const onKeyDown: JSX.EventHandler<HTMLInputElement, KeyboardEvent> = (
    event
  ) => {
    if (event.isComposing || event.keyCode === 229) return;
    const list = rows();
    if (event.key === 'ArrowDown' && !props.live) {
      event.preventDefault();
      reopen();
      setActive((i) => (list.length === 0 ? -1 : (i + 1) % list.length));
    } else if (event.key === 'ArrowUp' && !props.live) {
      event.preventDefault();
      setActive((i) =>
        list.length === 0 ? -1 : (i <= 0 ? list.length : i) - 1
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = list[active()];
      if (row && open()) pick(row);
      else commit(draft());
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (open()) close();
      else if (draft() || props.value) clear();
      else input?.blur();
    }
  };

  return (
    <div
      ref={root}
      class={cn(
        'flex min-w-0 shrink-0 items-center',
        !props.flush && 'px-4 pt-1 pb-3'
      )}
      data-assets-search=""
    >
      <div
        class="relative min-w-0 flex-1"
        onFocusOut={(event) => {
          const next = event.relatedTarget as Node | null;
          // A chip's menu takes focus while it is open; the panel stays.
          if (root?.contains(next) || inLayer(next)) return;
          close();
        }}
      >
        <div
          class={cn(
            'flex h-10 items-center gap-2 rounded-full border border-edge-muted bg-ink/[0.04] px-4 transition-colors focus-within:border-accent focus-within:bg-surface',
            panelOpen() && 'rounded-b-none rounded-t-[1.25rem] border-b-transparent'
          )}
        >
          <SearchIcon
            class="size-4 shrink-0 text-ink-muted"
            aria-hidden="true"
          />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label={props.placeholder}
            aria-expanded={panelOpen()}
            aria-controls="assets-search-suggestions"
            aria-autocomplete="list"
            aria-activedescendant={
              active() >= 0 ? `assets-search-option-${active()}` : undefined
            }
            data-assets-search-input=""
            autocomplete="off"
            spellcheck={false}
            placeholder={props.placeholder}
            value={draft()}
            class="h-full min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-muted"
            onFocus={() => reopen()}
            onMouseDown={() => reopen()}
            onInput={(event) => {
              const typed = event.currentTarget.value;
              setDraft(typed);
              setOpen(true);
              setActive(-1);
              // Trash and Starred filter their own lists as you type; Assets
              // only offers suggestions until Enter sends the words.
              if (props.live) props.onCommit(typed);
              else props.native?.suggest?.(typed);
              // Emptied by hand: back to the folder, as the clear button does.
              else if (!typed.trim() && props.value) {
                setSearchSubmitted(false);
                props.onCommit('');
              }
            }}
            onKeyDown={onKeyDown}
          />
          <Show when={draft() || props.value}>
            <button
              type="button"
              aria-label={t('drive.clearSearch')}
              class="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted not-touch:hover:bg-hover not-touch:hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
              onClick={clear}
            >
              <CloseIcon class="size-3.5" aria-hidden="true" />
            </button>
          </Show>
        </div>
        <Show when={panelOpen()}>
          <div
            data-assets-search-panel=""
            class="menu-surface absolute inset-x-0 top-full z-30 flex max-h-[min(28rem,70vh)] flex-col overflow-hidden rounded-b-xl"
            // A click on the panel's empty space keeps the box focused.
            onMouseDown={(event) => {
              const target = event.target as Element;
              if (!target.closest('button, [role="option"]'))
                event.preventDefault();
            }}
          >
            <div
              class="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-3 pb-2"
              data-assets-search-chips=""
            >
              <FilterChip
                name="type"
                label={t('drive.searchFilterType')}
                value={searchType()}
                options={QUEWD_SEARCH_TYPES.map((value) => ({
                  value,
                  label: t(TYPE_LABEL[value]),
                }))}
                onChange={setSearchType}
              />
              <FilterChip
                name="owner"
                label={t('drive.searchFilterOwner')}
                value={searchOwnedByMe() ? 'me' : undefined}
                options={[{ value: 'me', label: t('drive.searchOwnerMe') }]}
                onChange={(value) => setSearchOwnedByMe(value === 'me')}
              />
              <FilterChip
                name="date"
                label={t('drive.searchFilterDate')}
                value={searchWhen()}
                options={SEARCH_WHEN.map((value) => ({
                  value,
                  label: t(WHEN_LABEL[value]),
                }))}
                onChange={setSearchWhen}
              />
            </div>
            <Show when={rows().length > 0}>
              <ul
                id="assets-search-suggestions"
                role="listbox"
                aria-label={t('drive.searchSuggestions')}
                data-assets-search-suggestions=""
                class="min-h-0 flex-1 overflow-y-auto py-1"
              >
                <For each={rows()}>
                  {(row, index) => (
                    <li
                      id={`assets-search-option-${index()}`}
                      role="option"
                      aria-selected={active() === index()}
                      data-suggestion={row.kind}
                      class={cn(
                        'flex min-w-0 items-center gap-3 px-4 py-2 text-sm text-ink',
                        active() === index()
                          ? 'bg-accent/15'
                          : 'not-touch:hover:bg-hover'
                      )}
                      // Before the field loses focus, so the pick is not lost.
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => setActive(index())}
                      onClick={() => pick(row)}
                    >
                      {row.kind === 'recent' && (
                        <>
                          <ClockIcon
                            class="size-4 shrink-0 text-ink-muted"
                            aria-hidden="true"
                          />
                          <span class="min-w-0 flex-1 truncate">
                            {row.query}
                          </span>
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={t('drive.searchRemoveRecent', {
                              query: row.query,
                            })}
                            class="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-muted not-touch:hover:bg-hover"
                            onClick={(event) => {
                              event.stopPropagation();
                              forgetSearch(row.query);
                            }}
                          >
                            <CloseIcon class="size-3" aria-hidden="true" />
                          </button>
                        </>
                      )}
                      {row.kind === 'native' && (
                        <>
                          <Show
                            when={row.hit.isFolder}
                            fallback={
                              <SearchIcon
                                class="size-4 shrink-0 text-ink-muted"
                                aria-hidden="true"
                              />
                            }
                          >
                            <FolderIcon
                              class="size-4 shrink-0 text-ink"
                              aria-hidden="true"
                            />
                          </Show>
                          <span class="min-w-0 flex-1 truncate">
                            {row.hit.name}
                          </span>
                        </>
                      )}
                      {row.kind === 'hit' && (
                        <>
                          <Show
                            when={row.hit.kind === 'folder'}
                            fallback={
                              <SearchIcon
                                class="size-4 shrink-0 text-ink-muted"
                                aria-hidden="true"
                              />
                            }
                          >
                            <FolderIcon
                              class="size-4 shrink-0 text-ink"
                              aria-hidden="true"
                            />
                          </Show>
                          <span class="min-w-0 flex-1 truncate">
                            {hitName(row.hit)}
                          </span>
                          <span class="max-w-[45%] shrink truncate text-xs text-ink-muted">
                            {hitPlace(row.hit)}
                          </span>
                        </>
                      )}
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={searchesLibrary(draft().trim())}>
              <div class="flex shrink-0 items-center justify-end border-t border-edge-divider px-2 py-1.5">
                <button
                  type="button"
                  data-assets-search-all=""
                  class="rounded-full px-3 py-1.5 text-sm text-accent not-touch:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => commit(draft())}
                >
                  {t('drive.searchAllResultsButton')}
                </button>
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );
}
