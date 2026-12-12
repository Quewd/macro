import '@fontsource-variable/inter';
import '@app/index.css';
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
import { macroDarkTheme } from '../../theme/themes/quewd-dark';
import { ExploreView } from '../views/explore-home';

/**
 * Explore with the live public catalog and portfolio, read through the dev
 * server's quewd.com proxy. `?icons` shows the rail glyphs instead, outline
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

document.documentElement.dataset.themeLight = 'false';
for (const [token, value] of Object.entries(macroDarkTheme.colorTokens)) {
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
          <ExploreView />
        )}
      </QueryClientProvider>
    ),
    root
  );
