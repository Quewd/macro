import '@fontsource-variable/inter';
import '../../../index.css';
import { clearComposerStorage } from '@core/auth/clear-composer-storage';
import { ToastRegion } from '@core/component/Toast/ToastRegion';
import { ImperativeDialogHost } from '@ui/components/ImperativeDialog';
import { err, ok, okAsync } from 'neverthrow';
import { batch, createSignal, onMount, Show } from 'solid-js';
import { render } from 'solid-js/web';
import {
  setLiveThemeMode,
  setThemeColorTokens,
} from '../../theme/signals/themeSignals';
import { quewdDarkTheme } from '../../theme/themes/quewd-dark';
import { quewdLightTheme } from '../../theme/themes/quewd-light';
import { normalizeThemeColorTokens } from '../../theme/utils/themeColorTokens';
import { themeCssVars } from '../../theme/utils/themeCssVars';
import type { PromptDisplay } from '../core/displays';
import type { OrderScript } from '../core/script-list';
import type { DesktopEvent, DesktopPrompter } from '../queries/desktop-bridge';
import { TeleprompterView } from '../views/teleprompter-view';

declare global {
  interface Window {
    desktop: (event: DesktopEvent) => void;
    openedDisplay: string | undefined;
    setOrders: (ids: string[], delivered?: string[]) => void;
    failWatch: boolean;
    signOut: () => void;
  }
}

// Invented orders: nothing here comes from a real client.
const LONG = Array.from(
  { length: 14 },
  (_, index) =>
    `Point ${index + 1}. This invented sentence is here to be read out loud at an even pace, and it is long enough to wrap onto more than one line.`
).join('\n\n');

const order = (
  orderId: string,
  clientName: string,
  title: string,
  brief: string,
  dueAt: string | null
): OrderScript => ({
  orderId,
  clientName,
  title,
  brief,
  status: 'in_progress',
  dueAt,
  createdAt: '2026-12-01T12:00:00Z',
});

const ORDERS = [
  order(
    'order-1',
    'Sample Client A',
    'Product ad, 60 seconds',
    `# Hook\nStop scrolling. This is an invented script for a test.\n\n# Offer\n${LONG}\n\n# Call to action\nTry it today.`,
    '2026-12-16T12:00:00Z'
  ),
  order(
    'order-2',
    'Sample Client B',
    'Testimonial',
    '',
    '2026-12-18T12:00:00Z'
  ),
  order(
    'order-3',
    'Sample Client C',
    'Explainer',
    'One short invented paragraph.\n\nAnd a second one.',
    null
  ),
];

const DISPLAYS: PromptDisplay[] = [
  {
    id: '1',
    name: 'Built-in Display',
    width: 1728,
    height: 1117,
    current: true,
  },
  {
    id: '2',
    name: 'Elgato Prompter XL',
    width: 1920,
    height: 1080,
    current: false,
  },
  {
    id: '3',
    name: 'Studio Display',
    width: 2560,
    height: 1440,
    current: false,
  },
];

/** A stand-in for the desktop app: it opens the same page as a window. */
function fakeDesktop(): DesktopPrompter {
  const query = new URLSearchParams(location.search);
  const [displays] = createSignal(
    query.has('laptop') ? DISPLAYS.slice(0, 1) : DISPLAYS
  );
  return {
    displays,
    open: (id) => {
      window.openedDisplay = id;
      window.open('/teleprompter-screen.html', 'prompter', 'popup');
      return okAsync(null);
    },
    close: () => okAsync(null),
    watch: async (onEvent) => {
      if (window.failWatch) return err('the app is busy');
      window.desktop = onEvent;
      onEvent({ type: 'status', status: 'missing' });
      return ok(() => {});
    },
  };
}

function Fixture() {
  const query = new URLSearchParams(location.search);
  const [orders, setOrders] = createSignal(
    query.has('later') ? ORDERS.slice(1) : ORDERS
  );
  const [delivered, setDelivered] = createSignal<string[]>();
  window.setOrders = (ids, reviewing) =>
    batch(() => {
      setOrders(
        ids.flatMap((id) => ORDERS.filter((order) => order.orderId === id))
      );
      setDelivered(reviewing);
    });
  window.signOut = clearComposerStorage;
  const desktop = query.has('desktop') ? fakeDesktop() : undefined;
  onMount(() => {
    const dark = query.has('dark');
    const theme = dark ? quewdDarkTheme : quewdLightTheme;
    setLiveThemeMode(theme.mode);
    setThemeColorTokens(
      normalizeThemeColorTokens(theme.colorTokens, theme.mode)
    );
    for (const [key, value] of Object.entries(themeCssVars(theme)))
      document.documentElement.style.setProperty(key, value);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.documentElement.dataset.themeLight = String(!dark);
  });
  return (
    <div class="h-dvh bg-panel text-ink">
      <TeleprompterView
        userId="fixture-user"
        orders={query.has('empty') ? [] : orders()}
        delivered={delivered()}
        desktop={desktop}
      />
      <ImperativeDialogHost />
      <Show when={query.has('toasts')}>
        <ToastRegion />
      </Show>
    </div>
  );
}

const root = document.getElementById('root');
if (root) render(() => <Fixture />, root);
