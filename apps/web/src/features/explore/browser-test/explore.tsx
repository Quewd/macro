import '@fontsource-variable/inter';
import '@app/index.css';
import { createMemoryHistory, MemoryRouter, Route } from '@solidjs/router';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { For } from 'solid-js';
import { render } from 'solid-js/web';
import { NavGlyph } from '../../../components/app/sidebar-next/nav-glyph';
import {
  QuewdAssetsIcon,
  QuewdAssetsOutlineIcon,
  QuewdExploreIcon,
  QuewdExploreOutlineIcon,
  QuewdHomeIcon,
  QuewdHomeOutlineIcon,
  QuewdMessagesIcon,
  QuewdMessagesOutlineIcon,
  QuewdQuewIcon,
  QuewdQuewOutlineIcon,
} from '../../../components/app/sidebar-next/quewd-icons';
import { QuewdBackdrop } from '../../agents-view/components/quewd-backdrop/QuewdBackdrop';
import { quewdDarkTheme } from '../../theme/themes/quewd-dark';
import { ExplorePanel } from '../views/explore-panel';

/**
 * Explore with V2's own copy of the public catalog and portfolio, over the
 * split's cell field as the app draws it. `?icons` shows the rail glyphs instead, outline
 * and filled, so Explore's planet can be compared with its neighbours.
 */
const RAIL = [
  [QuewdHomeOutlineIcon, QuewdHomeIcon],
  [QuewdQuewOutlineIcon, QuewdQuewIcon],
  [QuewdExploreOutlineIcon, QuewdExploreIcon],
  [QuewdMessagesOutlineIcon, QuewdMessagesIcon],
  [QuewdAssetsOutlineIcon, QuewdAssetsIcon],
] as const;

function RailIcons() {
  return (
    <div
      class="flex flex-col gap-6 bg-page p-6 text-ink"
      data-testid="rail-icons"
    >
      <For each={[false, true]}>
        {(filled) => (
          <div class="flex gap-6">
            <For each={RAIL}>
              {([icon, iconActive]) => (
                <NavGlyph
                  icon={icon}
                  iconActive={iconActive}
                  filled={filled}
                  class="size-6"
                />
              )}
            </For>
          </div>
        )}
      </For>
    </div>
  );
}

function ExploreInSplit() {
  const history = createMemoryHistory();
  history.set({ value: '/' });
  return (
    <div class="relative isolate h-dvh">
      <div class="pointer-events-none absolute inset-0 -z-10">
        <QuewdBackdrop cover="parent" />
      </div>
      <MemoryRouter history={history}>
        <Route path="*" component={() => <ExplorePanel />} />
      </MemoryRouter>
    </div>
  );
}

document.documentElement.dataset.themeLight = 'false';
for (const [token, value] of Object.entries(quewdDarkTheme.colorTokens)) {
  document.documentElement.style.setProperty(`--color-${token}`, value);
}

const client = new QueryClient();
const root = document.getElementById('root');
if (root)
  render(
    () => (
      <QueryClientProvider client={client}>
        {new URLSearchParams(location.search).has('icons') ? (
          <RailIcons />
        ) : (
          <ExploreInSplit />
        )}
      </QueryClientProvider>
    ),
    root
  );
