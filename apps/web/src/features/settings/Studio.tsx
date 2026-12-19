import { t } from '@app/lib/i18n';
import { SettingsCard, SettingsPage, SettingsRow } from './primitives';

/** What Studio does. Quewd V2 has no Studio page yet, so nothing links out. */
export function Studio() {
  return (
    <SettingsPage title={t('settingsNav.tabStudio')}>
      <SettingsCard>
        <SettingsRow
          label={t('settingsNav.tabStudio')}
          description={t('settingsNav.studioDescription')}
        />
      </SettingsCard>
    </SettingsPage>
  );
}
