import { describe, expect, it } from 'vitest';
import { NAV_DOCK_IDS } from '../sidebar-next/nav-map';
import { MOBILE_DOCK_VIEWS } from './mobile-dock-views';

describe('phone dock', () => {
  it('leads with every nav map section, Profile last of them', () => {
    expect(
      MOBILE_DOCK_VIEWS.slice(0, NAV_DOCK_IDS.length).map((view) => view.id)
    ).toEqual([...NAV_DOCK_IDS]);
  });
});
