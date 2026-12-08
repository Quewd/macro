import { ViewBreadcrumbs } from '@app/components/view-shell';
import { createMemo, type ParentProps, Show } from 'solid-js';
import { DriveLocationBreadcrumbItems } from '../components/DriveBreadcrumbs';
import { useDriveView } from '../context/drive-context';
import {
  DRIVE_VIEW_BREADCRUMB,
  type DriveLocationBreadcrumb,
  driveCallBreadcrumbValue,
  driveLocationBreadcrumbs,
} from '../core/breadcrumbs';
import {
  useDriveDetailNavigation,
  useOptionalDriveDetailNavigation,
} from '../drive-detail-navigation';

export function DriveBreadcrumbs(
  props: ParentProps<{ entries: DriveLocationBreadcrumb[] }>
) {
  const { state, sidebar, actions } = useDriveView();

  const navigation = useDriveDetailNavigation();

  const activeValue = () => {
    const callId = navigation.activeCallId();
    return callId
      ? driveCallBreadcrumbValue(callId)
      : (navigation.active()?.value ??
          props.entries.at(-1)?.value ??
          DRIVE_VIEW_BREADCRUMB);
  };
  return (
    <ViewBreadcrumbs.Root
      value={activeValue()}
      onChange={(value) => {
        const breadcrumb = props.entries.find((entry) => entry.value === value);

        if (!breadcrumb) {
          navigation.popTo(value);

          return;
        }

        const current = state.value().location;

        const location = breadcrumb.location;

        const isCurrent =
          (current.kind === 'tab' &&
            location.kind === 'tab' &&
            current.tab === location.tab) ||
          (current.kind === 'folder' &&
            location.kind === 'folder' &&
            current.id === location.id);

        if (isCurrent) navigation.clear();
        else state.navigate(location);
      }}
    >
      <DriveLocationBreadcrumbItems
        entries={props.entries}
        folders={sidebar.folders()}
        userId={actions.userId()}
        onOpenFolderInNewSplit={
          actions.canOpenNewSplit() ? actions.openFolderInNewSplit : undefined
        }
        onShareFolder={actions.shareFolder}
        onDeleteFolder={(folder) => {
          const parentId = sidebar
            .folders()
            .some(({ id }) => id === folder.parentId)
            ? folder.parentId
            : null;

          state.selectFolder(parentId ?? null);
        }}
      />
      {props.children}
    </ViewBreadcrumbs.Root>
  );
}

/**
 * The breadcrumb root for a workspace that draws no location bar of its own,
 * such as the touch workspace. A detail opened inside it registers its own
 * crumb, which throws without a root above it.
 */
export function DriveDetailBreadcrumbScope(props: ParentProps) {
  const { state, sidebar } = useDriveView();
  const navigation = useOptionalDriveDetailNavigation();

  const entries = createMemo(() =>
    navigation?.showsLocation()
      ? driveLocationBreadcrumbs(state.value().location, sidebar.folders())
      : []
  );

  return (
    <Show when={navigation} fallback={props.children}>
      <DriveBreadcrumbs entries={entries()}>{props.children}</DriveBreadcrumbs>
    </Show>
  );
}
