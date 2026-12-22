import { initializeBrowserObservability } from './observability/browser';
import './index.css';

import '@fontsource-variable/inter';
import '@fontsource-variable/roboto-mono';
import '@fontsource-variable/playfair-display';
// SolidDevtools retains disposed memos, causes memory leak
// import 'solid-devtools';
import { initializeLexical } from '@core/component/LexicalMarkdown/init';
import { isMobileWeb } from '@core/mobile/isMobileWeb';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { installEarlyIdentity } from '@core/util/early-identity';
import { fireAndForget } from '@core/util/fireAndForget';
import { markHighlightInheritance } from '@core/util/highlightInheritance';
import { noteFailedLoad } from '@core/util/loadReport';
import { getPlatform } from '@core/util/platform';
import { installPlatformFetch } from '@core/util/platformFetch';
import { installPressFeedback } from '@core/util/pressFeedback';
import {
  noteFreshLoad,
  recoverFromFailedLoad,
} from '@core/util/reloadForNewerBuild';
import { Telemetry } from '@quewd/observability';
import { initializeGraphqlSoupCache } from '@service-storage/graphql-soup';
import { initMonochromeIcons } from '@ui/utils/monochromeIcons';
import { ErrorBoundary, render } from 'solid-js/web';
import { FatalError } from './components/app/FatalError';
import { UpdateNotice } from './components/app/UpdateNotice';
import { interfaceLanguageReady } from './lib/i18n';
import { prepareNotificationLaunch } from './lib/tauri/notification-launch';
import { perfMark } from './observability/perf-marks';
import { stripFreshMarker } from './observability/reload';
import { startSpeedBeacon } from './observability/speed-beacon';
import { Root } from './routes/Root';

perfMark('boot.entry-evaluated');
// Not from `vite dev`: a developer's own machine is not a visit.
if (!import.meta.hot) startSpeedBeacon();

if (stripFreshMarker()) noteFreshLoad();
installPlatformFetch();
installEarlyIdentity();

initializeLexical();
initMonochromeIcons();

const renderApp = () => {
  const root = document.getElementById('root');
  if (!root) return console.error('Root element not found');
  document.documentElement.dataset.platform = getPlatform();
  document.documentElement.dataset.touchDevice = isTouchDevice()
    ? 'true'
    : 'false';
  // The phone website sizes like ChatGPT's and Claude's: no Dynamic Type root.
  if (isMobileWeb()) document.documentElement.dataset.mobileWeb = '';
  markHighlightInheritance();
  installPressFeedback();

  // Track current input modality (keyboard / mouse / touch) on the document element.
  // Used by hotkeys and other modality-aware behaviors.
  // Use capture phase to ensure we catch events even if they're stopped by handlers
  document.addEventListener(
    'keydown',
    () => {
      document.documentElement.dataset.modality = 'keyboard';
    },
    { capture: true }
  );

  document.addEventListener(
    'mousedown',
    () => {
      document.documentElement.dataset.modality = 'mouse';
    },
    { capture: true }
  );

  document.addEventListener(
    'touchstart',
    () => {
      document.documentElement.dataset.modality = 'touch';
    },
    { capture: true, passive: true }
  );

  // Every build, not only development: a render crash shows the branded
  // error screen instead of a blank page.
  render(
    () => (
      <>
        <ErrorBoundary
          fallback={(error, reset) => (
            <FatalError error={error} reset={reset} />
          )}
        >
          <Root />
        </ErrorBoundary>
        <UpdateNotice />
      </>
    ),
    root
  );
};

async function observabilityReady() {
  await initializeBrowserObservability();
  perfMark('boot.observability-ready');
}

async function languageReady() {
  await interfaceLanguageReady(1000);
  perfMark('boot.language-ready');
}

async function main() {
  perfMark('boot.main');
  // A translated interface waits for its messages (already loading, cached
  // after the first visit) so the first screen isn't English for a moment.
  await Promise.all([observabilityReady(), languageReady()]);
  // Install the shared host before login/request producers mount. Its local
  // handshake runs in the background; the first screen never waits for storage.
  fireAndForget(
    initializeGraphqlSoupCache().then(() => perfMark('boot.cache-ready')),
    'graphql-cache-startup'
  );
  try {
    await prepareNotificationLaunch();
  } catch (error) {
    Telemetry.error(error, { surface: 'notification-launch' });
  }

  console.log('App Version ', import.meta.env.__APP_VERSION__);

  // during `vite dev` (but not dev builds), don't inject analytics/observability
  if (!import.meta.hot) {
    // this event is emitted when dynamically loading a module or its CSS
    // fails, for example when you're using the app and a new version is
    // deployed. Reloads once, or offers the reload on the rail's update button
    // (a toast on touch layouts).
    window.addEventListener('vite:preloadError', (event) => {
      noteFailedLoad((event as Event & { payload?: unknown }).payload);
      fireAndForget(recoverFromFailedLoad(), 'failed-load-recovery');
    });
  }

  // `vite dev` only: a hot update of a shared module can leave the mounted
  // tree and the reloaded modules on different context instances, which lands
  // on the fatal error screen until the page is loaded again. Load it again.
  if (import.meta.hot) {
    import.meta.hot.on('vite:afterUpdate', () => {
      for (const delay of [100, 1500]) {
        setTimeout(() => {
          if (document.querySelector('[data-fatal-error]')) {
            window.location.reload();
          }
        }, delay);
      }
    });
  }

  // Local vite dev server only (its /__review middleware stores the comments):
  // `import.meta.hot` is absent from every built bundle, so this is stripped.
  // VITE_REVIEW_MODE=off keeps it off a dev server someone uses as the app.
  if (
    import.meta.env.VITE_LOCAL_STACK === 'true' &&
    import.meta.env.VITE_REVIEW_MODE !== 'off' &&
    import.meta.env.DEV &&
    import.meta.hot
  ) {
    try {
      const { mountReviewMode } = await import(
        './features/review-mode/review-ui'
      );
      mountReviewMode();
    } catch (error) {
      console.warn('review mode failed to load', error);
    }
  }

  perfMark('boot.render-start');
  renderApp();
  perfMark('boot.render-returned');
}

main().catch((error) => Telemetry.error(error, { surface: 'app-startup' }));
