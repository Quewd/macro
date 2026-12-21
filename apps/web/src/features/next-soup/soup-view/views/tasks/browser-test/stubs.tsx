// The soup view context for the fixture: the real sort state over the real
// sort configs, seeded from the stored preference the way soup-view.tsx does
// (`?sort=priority` stands in for an old stored Priority sort).
import { createSortState } from '@app/features/next-soup/create-sort-state';
import {
  SORT_CONFIGS,
  withoutRetiredSoupSort,
} from '@app/features/next-soup/soup-view/sort-options';

const stored = new URLSearchParams(location.search).get('sort');
const sort = createSortState(SORT_CONFIGS, ['updated_at']);
sort.setAll(
  withoutRetiredSoupSort(stored ? [stored] : ['updated_at']) as Parameters<
    typeof sort.setAll
  >[0]
);
const context = { soup: { sort } };

export const useSoupView = () => context as never;
export const useMaybeSoupView = () => undefined;
