import { cleanup, render } from '@solidjs/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  signedIn: false,
  navigate: vi.fn(),
  getForeignEntityBySource: vi.fn(),
  quewdFileUrl: vi.fn(),
}));
vi.mock('@core/util/cookies', () => ({ hasLoginCookie: () => m.signedIn }));
vi.mock('@solidjs/router', () => ({ useNavigate: () => m.navigate }));
vi.mock('@service-storage/client', () => ({
  storageServiceClient: {
    getForeignEntityBySource: m.getForeignEntityBySource,
  },
}));
vi.mock('../api', () => ({
  addReviewComment: vi.fn(),
  createReviewShare: vi.fn(),
  deleteReviewComment: vi.fn(),
  listReviewComments: vi.fn(),
  quewdFileUrl: m.quewdFileUrl,
}));
vi.mock('@app/components/app/DesktopDragStrip', () => ({
  DesktopDragStrip: () => null,
}));
vi.mock('@core/util/platform', () => ({ isTauri: () => false }));
vi.mock('@ui', () => ({
  Button: (props: { children?: unknown }) => (
    <button>{props.children as never}</button>
  ),
  Spinner: () => null,
}));

import { signInPath } from './model';
import { ReviewPage } from './ReviewPage';

beforeEach(() => {
  m.navigate.mockReset();
  m.getForeignEntityBySource.mockReset();
  m.getForeignEntityBySource.mockReturnValue(new Promise(() => undefined));
});
afterEach(cleanup);

describe('ReviewPage signed out', () => {
  it('goes to sign-in without asking the server for the file', () => {
    m.signedIn = false;
    render(() => <ReviewPage id="file-1" />);
    expect(m.getForeignEntityBySource).not.toHaveBeenCalled();
    expect(m.quewdFileUrl).not.toHaveBeenCalled();
    expect(m.navigate).toHaveBeenCalledWith(signInPath('file-1', undefined));
  });

  it('loads the file when the browser is signed in', () => {
    m.signedIn = true;
    render(() => <ReviewPage id="file-1" />);
    expect(m.getForeignEntityBySource).toHaveBeenCalled();
    expect(m.navigate).not.toHaveBeenCalled();
  });
});
