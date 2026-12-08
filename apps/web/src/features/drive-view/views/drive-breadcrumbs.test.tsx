import { ViewBreadcrumbs } from '@app/components/view-shell';
import { cleanup, render } from '@solidjs/testing-library';
import { afterEach, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({
  current: undefined as
    | undefined
    | {
        active: () => undefined;
        activeCallId: () => undefined;
        showsLocation: () => boolean;
        popTo: () => void;
        clear: () => void;
      },
}));

vi.mock('../context/drive-context', () => ({
  useDriveView: () => ({
    state: {
      value: () => ({ location: { kind: 'tab', tab: 'owned' } }),
      navigate: () => {},
      selectFolder: () => {},
    },
    sidebar: { folders: () => [] },
    actions: {
      userId: () => 'user-1',
      canOpenNewSplit: () => false,
      openFolderInNewSplit: () => {},
      shareFolder: () => {},
    },
  }),
}));
vi.mock('../drive-detail-navigation', () => ({
  useDriveDetailNavigation: () => navigation.current,
  useOptionalDriveDetailNavigation: () => navigation.current,
}));
vi.mock('../components/DriveBreadcrumbs', () => ({
  DriveLocationBreadcrumbItems: () => null,
}));

import { DriveDetailBreadcrumbScope } from './drive-breadcrumbs';

/** What an opened file does: it registers its own crumb. */
function OpenedFile() {
  return (
    <ViewBreadcrumbs.Item value="detail:video" metadata={null}>
      {() => <span>the-edit-room</span>}
    </ViewBreadcrumbs.Item>
  );
}

afterEach(() => {
  cleanup();
  navigation.current = undefined;
});

it('lets a file opened in the touch workspace register its crumb', () => {
  navigation.current = {
    active: () => undefined,
    activeCallId: () => undefined,
    showsLocation: () => false,
    popTo: () => {},
    clear: () => {},
  };

  expect(() =>
    render(() => (
      <DriveDetailBreadcrumbScope>
        <OpenedFile />
        <p>player</p>
      </DriveDetailBreadcrumbScope>
    ))
  ).not.toThrow();
  expect(document.body.textContent).toContain('player');
});

it('still shows the workspace where no detail navigation exists', () => {
  render(() => (
    <DriveDetailBreadcrumbScope>
      <p>list</p>
    </DriveDetailBreadcrumbScope>
  ));

  expect(document.body.textContent).toContain('list');
});
