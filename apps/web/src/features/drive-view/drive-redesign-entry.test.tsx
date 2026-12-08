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

vi.mock('./context/drive-context', () => ({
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
vi.mock('./drive-detail-navigation', () => ({
  useDriveDetailNavigation: () => navigation.current,
  useOptionalDriveDetailNavigation: () => navigation.current,
}));
vi.mock('./components/DriveBreadcrumbs', () => ({
  DriveLocationBreadcrumbItems: () => null,
}));

const touch = vi.hoisted(() => ({ current: true }));
vi.mock('@core/mobile/isTouchDevice', () => ({
  isTouchDevice: () => touch.current,
}));
// The touch workspace is stood in for by what breaks without a root above it:
// an opened file registering its crumb.
vi.mock('./views/mobile/drive-redesign-mobile', () => ({
  DriveRedesignMobileWorkspace: () => (
    <>
      <ViewBreadcrumbs.Item value="detail:video" metadata={null}>
        {() => <span>the-edit-room</span>}
      </ViewBreadcrumbs.Item>
      <p>touch workspace</p>
    </>
  ),
}));
vi.mock('./views/redesign/drive-redesign-workspace', () => ({
  DriveRedesignWorkspace: () => <p>desktop workspace</p>,
}));

import { DriveRedesignEntry } from './drive-redesign-entry';

const NAVIGATION = {
  active: () => undefined,
  activeCallId: () => undefined,
  showsLocation: () => false,
  popTo: () => {},
  clear: () => {},
};

afterEach(() => {
  cleanup();
  navigation.current = undefined;
  touch.current = true;
});

it('gives a file opened in the touch workspace a breadcrumb root', () => {
  navigation.current = NAVIGATION;

  expect(() => render(() => <DriveRedesignEntry />)).not.toThrow();
  expect(document.body.textContent).toContain('touch workspace');
});

it('leaves the desktop workspace as it was', () => {
  navigation.current = NAVIGATION;
  touch.current = false;

  render(() => <DriveRedesignEntry />);

  expect(document.body.textContent).toContain('desktop workspace');
});
