import type { SoupSectionHeaderRow } from '@app/features/soup';
import { t } from '@app/lib/i18n';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import CheckIcon from '@icon/system/regular/check.svg';
import DotsThreeIcon from '@icon/system/regular/dots-three.svg';
import FunnelIcon from '@icon/system/regular/funnel-simple.svg';
import PushPinIcon from '@icon/system/regular/push-pin.svg';
import PushPinSlashIcon from '@icon/system/regular/push-pin-slash.svg';
import { cn, Dropdown } from '@ui';
import { For, type JSX, Show } from 'solid-js';
import type {
  HomeRecentsGroup,
  HomeRecentsSort,
} from '../queries/home-sections';

const sectionLabel = (id: string) =>
  id === 'pinned' ? t('viewMenus.homePinned') : t('viewMenus.homeRecents');

/**
 * A section's title in Home's sidebar ("Pinned", "Recents"): small muted text
 * with a chevron that folds the section.
 */
export function HomeSectionHeader(props: {
  row: SoupSectionHeaderRow;
  open: boolean;
  onToggle: () => void;
  isFirst: boolean;
  /** Controls at the header's right, such as Recents' sort menu. */
  actions?: JSX.Element;
}) {
  return (
    <div id={props.row.id} role="row" data-home-section={props.row.sectionId}>
      <div
        role="gridcell"
        class={cn(
          'group/section mx-(--sidebar-gutter) flex h-(--sidebar-row-height) items-center gap-1',
          !props.isFirst && 'mt-3'
        )}
      >
        <button
          type="button"
          aria-expanded={props.open}
          data-home-section-toggle={props.row.sectionId}
          class="flex h-6 min-w-0 items-center gap-1 rounded-md px-(--sidebar-item-inset) text-sm font-medium text-ink-extra-muted outline-none hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-accent"
          onClick={() => props.onToggle()}
        >
          <span class="truncate">{sectionLabel(props.row.sectionId)}</span>
          <CaretDownIcon
            class={cn(
              'size-3 shrink-0 transition-transform',
              !props.open && '-rotate-90'
            )}
          />
        </button>
        <span class="flex-1" />
        {props.actions}
      </div>
    </div>
  );
}

function RadioSub<T extends string>(props: {
  label: string;
  marker: string;
  value: T;
  options: { value: T; label: () => string }[];
  onChange: (value: T) => void;
}) {
  const current = () =>
    props.options.find((option) => option.value === props.value)?.label();
  return (
    <Dropdown.Sub>
      <Dropdown.SubTrigger data-home-recents-menu={props.marker}>
        <span class="flex-1">{props.label}</span>
        <span class="text-xs text-ink-extra-muted">{current()}</span>
      </Dropdown.SubTrigger>
      <Dropdown.SubContent>
        <Dropdown.RadioGroup
          value={props.value}
          onChange={(value) => {
            const option = props.options.find((item) => item.value === value);
            if (option) props.onChange(option.value);
          }}
        >
          <For each={props.options}>
            {(option) => (
              <Dropdown.RadioItem
                value={option.value}
                data-home-recents-option={option.value}
              >
                <span class="flex-1">{option.label()}</span>
                <Dropdown.ItemIndicator>
                  <CheckIcon class="size-3.5 text-accent" />
                </Dropdown.ItemIndicator>
              </Dropdown.RadioItem>
            )}
          </For>
        </Dropdown.RadioGroup>
      </Dropdown.SubContent>
    </Dropdown.Sub>
  );
}

/** Recents' filter button: Group by and Sort by. */
export function HomeRecentsMenu(props: {
  sortBy: HomeRecentsSort;
  groupBy: HomeRecentsGroup;
  onSortBy: (sortBy: HomeRecentsSort) => void;
  onGroupBy: (groupBy: HomeRecentsGroup) => void;
}) {
  return (
    <Dropdown placement="bottom-start">
      <Dropdown.Trigger
        variant="ghost"
        size="icon-sm"
        aria-label={t('viewMenus.homeRecentsOptions')}
        class="opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100 data-expanded:opacity-100"
        data-home-recents-filter=""
      >
        <FunnelIcon class="size-3.5" />
      </Dropdown.Trigger>
      <Dropdown.Content class="min-w-52 max-w-80">
        <RadioSub
          label={t('viewMenus.homeGroupBy')}
          marker="group"
          value={props.groupBy}
          options={[
            { value: 'none', label: () => t('viewMenus.homeNone') },
            { value: 'date', label: () => t('viewMenus.homeDate') },
          ]}
          onChange={props.onGroupBy}
        />
        <RadioSub
          label={t('viewMenus.homeSortBy')}
          marker="sort"
          value={props.sortBy}
          options={[
            {
              value: 'activity',
              label: () => t('viewMenus.homeLastActivity'),
            },
            { value: 'name', label: () => t('viewMenus.homeName') },
          ]}
          onChange={props.onSortBy}
        />
      </Dropdown.Content>
    </Dropdown>
  );
}

/**
 * "View all" under Recents: a centred button on the rows' raised plate. It
 * waits until the list is scrolled to its bottom (`shown`), then rises in;
 * keyboard focus also shows it.
 */
export function HomeViewAllRow(props: {
  shown: boolean;
  onViewAll: () => void;
}) {
  return (
    <div role="row">
      <div
        role="gridcell"
        class="mx-(--sidebar-gutter) flex h-(--sidebar-row-height) items-center justify-center touch:h-11"
      >
        <button
          type="button"
          data-home-view-all=""
          data-shown={props.shown ? '' : undefined}
          class={cn(
            'row-plate flex h-7 items-center rounded-[var(--radius-control,10px)] px-4 text-sm font-medium text-ink outline-none transition-[opacity,translate] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent hover:text-accent motion-reduce:transition-none touch:h-9',
            props.shown
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-1 opacity-0 focus-visible:pointer-events-auto focus-visible:translate-y-0 focus-visible:opacity-100'
          )}
          onClick={() => props.onViewAll()}
        >
          {t('viewMenus.homeViewAll')}
        </button>
      </div>
    </div>
  );
}

/** A Home row's hover "···": pin or unpin it. */
export function HomeRowMenu(props: {
  pinned: boolean;
  onTogglePin: () => void;
}) {
  // The row opens on mouse down; the menu's presses must not reach it.
  const keep = (event: MouseEvent) => event.stopPropagation();
  return (
    <span class="flex" onMouseDown={keep} onClick={keep}>
      <Dropdown placement="bottom-end">
        <Dropdown.Trigger
          variant="ghost"
          size="icon-xs"
          aria-label={t('viewMenus.homeRowActions')}
          data-home-row-menu=""
        >
          <DotsThreeIcon class="size-4" />
        </Dropdown.Trigger>
        <Dropdown.Content class="min-w-40 max-w-72">
          <Dropdown.Item
            data-home-pin-toggle=""
            onSelect={() => props.onTogglePin()}
          >
            <Show
              when={props.pinned}
              fallback={<PushPinIcon class="size-4 shrink-0" />}
            >
              <PushPinSlashIcon class="size-4 shrink-0" />
            </Show>
            <span class="flex-1">
              {props.pinned ? t('viewMenus.homeUnpin') : t('viewMenus.homePin')}
            </span>
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown>
    </span>
  );
}
