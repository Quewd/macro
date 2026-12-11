import '@fontsource-variable/inter';
import '@app/index.css';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { render } from 'solid-js/web';
import { macroDarkTheme } from '../../theme/themes/quewd-dark';
import { ExploreView } from '../views/explore-home';

/**
 * Explore with the live public catalog and portfolio, read through the dev
 * server's quewd.com proxy. Each Ask writes its words to
 * `document.body.dataset.asked`, where the browser test reads them.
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
        <ExploreView
          onAsk={(input) => {
            document.body.dataset.asked = input;
          }}
        />
      </QueryClientProvider>
    ),
    root
  );
