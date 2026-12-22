import { useFeatureFlag } from '@app/lib/analytics/posthog';
import { enableCodexAgents } from '@core/constant/featureFlags';
import { useSettingsTabAvailable } from '@core/constant/settingsTabsConfig';
import type { Accessor } from 'solid-js';

/**
 * Whether the Codex surfaces are rolled out to this user. Codex is connected
 * in Settings > Harness, a developer page; someone who cannot open it could
 * never connect an account, so @codex and the composer choice would lead
 * nowhere. Both the flag and that page are required.
 */
export function useCodexAgentsAccess(): Accessor<boolean> {
  const codex = useFeatureFlag(enableCodexAgents);
  const tabAvailable = useSettingsTabAvailable();
  return () => codex().enabled && tabAvailable('Harness');
}
