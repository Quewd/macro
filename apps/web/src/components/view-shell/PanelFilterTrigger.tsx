import FilterIcon from '@icon/system/regular/funnel-simple.svg';
import { CountBadge, Dropdown } from '@ui';

/** The Filter icon of a list's header: how many filters are on, beside it. */
export function PanelFilterTrigger(props: {
  label: string;
  activeCount: number;
}) {
  return (
    <Dropdown.Trigger
      aria-label={props.label}
      tooltip={props.label}
      variant="ghost"
      size={props.activeCount ? 'xs' : 'icon-xs'}
      data-panel-filter=""
    >
      <FilterIcon class="size-4 shrink-0" />
      <CountBadge count={props.activeCount} />
    </Dropdown.Trigger>
  );
}
