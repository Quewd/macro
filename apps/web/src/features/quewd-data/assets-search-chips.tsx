import { t } from '@app/lib/i18n';
import CaretIcon from '@icon/system/regular/caret-down.svg';
import { cn, Dropdown } from '@ui';
import { For } from 'solid-js';
import {
  SEARCH_WHEN,
  type SearchWhen,
  searchOwnedByMe,
  searchType,
  searchWhen,
  setSearchOwnedByMe,
  setSearchType,
  setSearchWhen,
} from './assets-search-state';
import { QUEWD_SEARCH_TYPES, type QuewdSearchType } from './drive-api';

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

/**
 * Type, Owner and Date: the search's filter chips, in the panel under the
 * box and again above the results, as in Google Drive.
 */
export function AssetsSearchChips() {
  return (
    <>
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
    </>
  );
}
