import { ListSkeleton } from '@app/components/view-shell/ListSkeleton';
import { t } from '@app/lib/i18n';
import type { OwnCallRecordingSettings } from '@service-call/client';
import { Button, ToggleSwitch } from '@ui';
import { Match, Show, Switch } from 'solid-js';
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
} from '../../settings/primitives';

/**
 * Settings › Calls' recording section: whether calls the person starts or
 * organizes are recorded, and whether everyone else who joins is asked to
 * agree first. Asking only matters while recording is on, so it is disabled
 * otherwise. Where the server cannot record, the switch is off and locked.
 */
export function RecordingSettings(props: {
  settings: OwnCallRecordingSettings | undefined;
  pending: boolean;
  error: boolean;
  onRetry: () => void;
  onChange: (settings: OwnCallRecordingSettings) => void;
}) {
  const recording = () => props.settings?.recordingEnabled ?? false;
  // Off unless the server says it can record: an older one says nothing.
  const unavailable = () =>
    props.settings !== undefined && !props.settings.recordingAvailable;
  return (
    <SettingsSection
      title={t('calls.settingsRecording')}
      target="Recording"
      description={t('calls.settingsRecordingDescription')}
    >
      <SettingsCard>
        <SettingsRow
          label={t('calls.settingsRecordCalls')}
          description={
            props.error
              ? t('calls.settingsLoadFailed')
              : unavailable()
                ? t('calls.settingsRecordCallsUnavailable')
                : t('calls.settingsRecordCallsDescription')
          }
          muted={unavailable()}
        >
          <Switch>
            <Match when={props.error}>
              <Button variant="ghost" size="sm" onClick={() => props.onRetry()}>
                {t('common.retry')}
              </Button>
            </Match>
            <Match when={props.settings}>
              {(settings) => (
                <ToggleSwitch
                  size="md"
                  label={t('calls.settingsRecordCalls')}
                  labelClass="sr-only"
                  checked={!unavailable() && settings().recordingEnabled}
                  disabled={unavailable()}
                  onChange={(recordingEnabled) =>
                    props.onChange({ ...settings(), recordingEnabled })
                  }
                />
              )}
            </Match>
            <Match when={props.pending}>
              <ListSkeleton.Bar class="h-6 w-11 rounded-full" />
            </Match>
          </Switch>
        </SettingsRow>
        <Show when={!unavailable() && props.settings}>
          {(settings) => (
            <SettingsRow
              label={t('calls.settingsRequireConsent')}
              description={
                recording()
                  ? t('calls.settingsRequireConsentDescription')
                  : t('calls.settingsRequireConsentNeedsRecording')
              }
              muted={!recording()}
            >
              <ToggleSwitch
                size="md"
                label={t('calls.settingsRequireConsent')}
                labelClass="sr-only"
                checked={recording() && settings().requireConsent}
                disabled={!recording()}
                onChange={(requireConsent) =>
                  props.onChange({ ...settings(), requireConsent })
                }
              />
            </SettingsRow>
          )}
        </Show>
      </SettingsCard>
    </SettingsSection>
  );
}
