import { liveHref } from '@app/features/explore/core/explore-model';
import { t } from '@app/lib/i18n';
import { openExternalUrl } from '@core/util/url';
import { Button } from '@ui';
import { SettingsCard, SettingsPage, SettingsRow } from './primitives';

/** Studio runs on quewd.com; its page here opens it there. */
export function Studio() {
  return (
    <SettingsPage title={t('settingsNav.tabStudio')}>
      <SettingsCard>
        <SettingsRow
          label={t('settingsNav.tabStudio')}
          description={t('settingsNav.studioDescription')}
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openExternalUrl(liveHref('/studio'))}
          >
            {t('settingsNav.studioOpen')}
          </Button>
        </SettingsRow>
      </SettingsCard>
    </SettingsPage>
  );
}
