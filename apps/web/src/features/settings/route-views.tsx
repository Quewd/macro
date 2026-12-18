import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { onMount } from 'solid-js';
import { SettingsPanelComponentWrapper } from './Settings';

export const SettingsRouteView = withAuth(() => {
  const panel = useSplitPanelOrThrow();
  onMount(() => panel.handle.setDisplayName(t('nav.settings')));
  return <SettingsPanelComponentWrapper />;
});
