import { isTouchDevice } from '@core/mobile/isTouchDevice';
import NotePencilIcon from '@icon/system/regular/note-pencil.svg';
import { pressHandlers } from '@ui';
import { type JSX, Show } from 'solid-js';
import { ViewCreateButton } from './ViewCreateButton';
import { ViewSidebar } from './ViewSidebar';

export function SidebarCreateHeader(props: {
  title: string;
  label: string;
  onCreate: () => void;
  /** View controls (e.g. filters) beside search, at the header's right. */
  actions?: JSX.Element;
  createAction?: JSX.Element;
  search?: () => JSX.Element;
  searchLabel?: string;
  searchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
}) {
  return (
    <header class="flex shrink-0 flex-col">
      <ViewSidebar.Header
        search={props.search}
        searchLabel={props.searchLabel}
        searchOpen={props.searchOpen}
        onSearchOpenChange={props.onSearchOpenChange}
        actions={props.actions}
      >
        <div class="flex min-w-0 items-center gap-1">
          <ViewSidebar.CloseButton class="shrink-0" />
          <ViewSidebar.Title>{props.title}</ViewSidebar.Title>
        </div>
      </ViewSidebar.Header>
      <ViewSidebar.Primary>
        {props.createAction ?? (
          <SidebarCreateButton label={props.label} onCreate={props.onCreate} />
        )}
      </ViewSidebar.Primary>
    </header>
  );
}

export function SidebarCreateButton(props: {
  label: string;
  onCreate: () => void;
  ref?: (element: HTMLElement) => void;
}) {
  return (
    <Show
      when={!isTouchDevice()}
      fallback={
        <ViewSidebar.Action
          ref={props.ref}
          {...pressHandlers((event) => {
            event.preventDefault();
            props.onCreate();
          })}
        >
          <NotePencilIcon
            data-sidebar-row-icon=""
            class="size-4 shrink-0 text-ink"
          />
          <span class="truncate">{props.label}</span>
        </ViewSidebar.Action>
      }
    >
      {/* A labelled New (Home's "New chat") does what it says. */}
      <ViewCreateButton
        presentation="sidebar"
        ownAction
        aria-label={props.label}
        ref={props.ref}
        {...pressHandlers((event) => {
          event.preventDefault();
          props.onCreate();
        })}
      />
    </Show>
  );
}
