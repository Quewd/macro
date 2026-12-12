import { expect, it } from 'vitest';
import {
  LIKELY_NEXT_VIEWS,
  OTHER_APP_VIEWS,
  SearchRouteView,
} from './lazy-route-views';

// The first search after a page load waited ~1.5 s for the Search view's code
// (v2-speed-errors, 12-11). It is warmed first, on idle, in every app.
it('warms the Search view first, before any other likely view', () => {
  expect(LIKELY_NEXT_VIEWS[0]).toBe(SearchRouteView);
  expect(OTHER_APP_VIEWS).not.toContain(SearchRouteView);
});
