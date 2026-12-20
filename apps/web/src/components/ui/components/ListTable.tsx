import { type JSX, splitProps } from 'solid-js';
import { cn } from '../utils/classname';

/*
<div role="grid">
  <ListTable.Header>
    <ListTable.Column class="flex-1">Name</ListTable.Column>
    <ListTable.Column class="w-28">Owner</ListTable.Column>
  </ListTable.Header>
  <ListTable.Row selected={isSelected(id)}>…</ListTable.Row>
</div>

A file or record list with a column header (Assets, Tasks, search results).
The header and every row paint the list surface (`bg-list-header`,
`bg-list-row`), which are one token by definition, so the header can never
come out a different colour from its rows. Hover, press and the selected
fill come from the list tokens too.
*/

export type ListTableHeaderProps = JSX.HTMLAttributes<HTMLDivElement> & {
  /** Stick to the top of the scroller as rows pass under it. */
  sticky?: boolean;
};

function ListTableHeader(props: ListTableHeaderProps) {
  const [local, rest] = splitProps(props, ['class', 'sticky']);
  return (
    <div
      role="row"
      data-list-header=""
      class={cn(
        'flex h-9 min-w-0 shrink-0 items-center gap-1.5 border-b border-edge-divider bg-list-header px-3 text-xs font-medium text-ink-muted select-none',
        local.sticky && 'sticky top-0 z-2',
        local.class
      )}
      {...rest}
    />
  );
}

function ListTableColumn(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['class']);
  return (
    <div
      role="columnheader"
      class={cn('flex min-w-0 items-center', local.class)}
      {...rest}
    />
  );
}

export type ListTableRowProps = JSX.HTMLAttributes<HTMLDivElement> & {
  selected?: boolean;
};

function ListTableRow(props: ListTableRowProps) {
  const [local, rest] = splitProps(props, ['class', 'selected']);
  return (
    <div
      role="row"
      data-list-row=""
      aria-selected={local.selected || undefined}
      class={cn(
        'flex min-w-0 items-center gap-1.5 bg-list-row px-3 transition-colors duration-(--duration-fast)',
        local.selected
          ? 'bg-row-selected outline-2 -outline-offset-2 outline-accent'
          : 'not-touch:hover:bg-list-row-hover active:bg-row-press',
        local.class
      )}
      {...rest}
    />
  );
}

export const ListTable = {
  Header: ListTableHeader,
  Column: ListTableColumn,
  Row: ListTableRow,
};
