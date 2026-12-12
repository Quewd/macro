import '@fontsource-variable/inter';
import '@app/index.css';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { render } from 'solid-js/web';
import { macroDarkTheme } from '../../theme/themes/quewd-dark';
import { ExploreView } from '../views/explore-home';

/**
 * Explore with the live public catalog and portfolio, read through the dev
 * server's quewd.com proxy.
 */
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
        <ExploreView />
      </QueryClientProvider>
    ),
    root
  );
