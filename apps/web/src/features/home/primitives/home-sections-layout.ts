import { makePersistedState } from '@app/lib/persistence';
import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { type Accessor, createEffect, createSignal, on } from 'solid-js';
import { createStore } from 'solid-js/store';
import { z } from 'zod';
import {
  DEFAULT_HOME_SECTIONS_LAYOUT,
  type HomeRecentsGroup,
  type HomeRecentsSort,
  type HomeSectionId,
  type HomeSectionsLayout,
} from '../queries/home-sections';

const STORAGE = createUserScopedStorage('quewd:home-sections');

const savedLayoutSchema = z.object({
  version: z.literal(1).default(1),
  collapsed: z.array(z.enum(['pinned', 'recents'])).default([]),
  sortBy: z.enum(['activity', 'name']).default('activity'),
  groupBy: z.enum(['none', 'date']).default('none'),
});

type SavedLayout = Omit<HomeSectionsLayout, 'expanded'>;

function readSavedLayout(userId: string): SavedLayout | undefined {
  const raw = STORAGE.read(userId);
  if (raw === null) return undefined;
  try {
    const parsed = savedLayoutSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * How Home's sidebar list is laid out: folded sections, Recents' sort and
 * grouping, remembered per person across reloads. "View all" lasts the visit.
 */
export function createHomeSectionsLayout(userId: Accessor<string | undefined>) {
  const [saved, setSaved] = makePersistedState(
    createStore<SavedLayout>({
      collapsed: [...DEFAULT_HOME_SECTIONS_LAYOUT.collapsed],
      sortBy: DEFAULT_HOME_SECTIONS_LAYOUT.sortBy,
      groupBy: DEFAULT_HOME_SECTIONS_LAYOUT.groupBy,
    }),
    {
      storages: {
        restore: () => {
          const id = userId();
          return id ? readSavedLayout(id) : undefined;
        },
        write: (value) => {
          const id = userId();
          if (!id) return;
          STORAGE.write(
            id,
            JSON.stringify({
              version: 1,
              collapsed: [...value.collapsed],
              sortBy: value.sortBy,
              groupBy: value.groupBy,
            })
          );
        },
      },
    }
  );
  // The signed-in user can arrive after the list mounts, e.g. on a reload.
  createEffect(
    on(
      userId,
      (id) => {
        const restored = id ? readSavedLayout(id) : undefined;
        if (restored) setSaved(restored);
      },
      { defer: true }
    )
  );
  const [expanded, setExpanded] = createSignal(false);

  const layout = (): HomeSectionsLayout => ({
    collapsed: saved.collapsed,
    sortBy: saved.sortBy,
    groupBy: saved.groupBy,
    expanded: expanded(),
  });

  return {
    layout,
    isOpen: (id: HomeSectionId) => !saved.collapsed.includes(id),
    toggle: (id: HomeSectionId) =>
      setSaved('collapsed', (collapsed) =>
        collapsed.includes(id)
          ? collapsed.filter((section) => section !== id)
          : [...collapsed, id]
      ),
    setSortBy: (sortBy: HomeRecentsSort) => setSaved('sortBy', sortBy),
    setGroupBy: (groupBy: HomeRecentsGroup) => setSaved('groupBy', groupBy),
    viewAll: () => setExpanded(true),
  };
}

export type HomeSectionsLayoutControls = ReturnType<
  typeof createHomeSectionsLayout
>;
