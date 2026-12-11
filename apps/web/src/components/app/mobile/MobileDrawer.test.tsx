import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileDrawer } from './MobileDrawer';

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);
vi.stubGlobal('scrollTo', vi.fn());

afterEach(cleanup);

const EDGE_TO_EDGE = ['inset-x-0', 'rounded-t-[24px]!'];

describe('phone bottom sheets', () => {
  it('run full width, flush to the bottom, with only the top corners rounded', () => {
    render(() => (
      <MobileDrawer initialOpen>
        <MobileDrawer.Portal>
          <MobileDrawer.Content aria-label="Sheet">Body</MobileDrawer.Content>
        </MobileDrawer.Portal>
      </MobileDrawer>
    ));
    const sheet = screen.getByRole('dialog', { name: 'Sheet' });
    for (const token of EDGE_TO_EDGE) expect(sheet.classList).toContain(token);
    expect(sheet.className).toContain('bottom-(--virtual-keyboard-height,0px)');
    expect(sheet.className).toContain(
      '[--mobile-sheet-safe-padding:var(--safe-bottom,0px)]'
    );
    expect(sheet.className).not.toMatch(/\+8px|inset-x-2|bottom-2\b/);
  });

  it('keeps the fixed-height sheet edge to edge too', () => {
    render(() => (
      <MobileDrawer initialOpen>
        <MobileDrawer.Portal>
          <MobileDrawer.FixedContent aria-label="Fixed">
            Body
          </MobileDrawer.FixedContent>
        </MobileDrawer.Portal>
      </MobileDrawer>
    ));
    const sheet = screen.getByRole('dialog', { name: 'Fixed' });
    for (const token of EDGE_TO_EDGE) expect(sheet.classList).toContain(token);
    expect(sheet.classList).toContain('bottom-0');
  });

  it('leaves side drawers alone', () => {
    render(() => (
      <MobileDrawer initialOpen side="left">
        <MobileDrawer.Portal>
          <MobileDrawer.Content aria-label="Side">Body</MobileDrawer.Content>
        </MobileDrawer.Portal>
      </MobileDrawer>
    ));
    const sheet = screen.getByRole('dialog', { name: 'Side' });
    expect(sheet.classList).toContain('inset-y-0');
    expect(sheet.classList).not.toContain('inset-x-0');
  });
});
