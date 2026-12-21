import { render } from '@solidjs/testing-library';
import { describe, expect, it } from 'vitest';
import type { EntityDisplay } from '../context/activity-context';
import { EntityMention } from './entity-mention';

const display = (deleted: boolean) =>
  ({
    name: () => 'Plan',
    icon: () => null,
    isLoading: () => false,
    hasPreviewAccess: () => false,
    blockOrFileType: () => null,
    linkParams: () => undefined,
    missingKind: () => 'item',
    missingDeleted: () => deleted,
  }) as unknown as EntityDisplay;

describe('activity entity mention for an item the viewer cannot see', () => {
  it('says deleted only when the item no longer exists', () => {
    const gone = render(() => (
      <EntityMention entityId="x" display={display(true)} />
    ));
    expect(gone.container.textContent).toBe('a deleted item');
    gone.unmount();
  });

  it("says the viewer can't open an item that still exists", () => {
    const closed = render(() => (
      <EntityMention entityId="x" display={display(false)} />
    ));
    expect(closed.container.textContent).toBe("an item you can't open");
    closed.unmount();
  });
});
