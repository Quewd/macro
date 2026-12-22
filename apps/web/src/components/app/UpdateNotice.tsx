import { t } from '@app/lib/i18n';
import {
  dismissUpdateNotice,
  updateNotice,
} from '@core/util/reloadForNewerBuild';
import QuewdLogo from '@icon/quewd-logo.svg';
import { Button } from '@ui/components/Button';
import { CloseIcon } from '@ui/icons';
import { Show } from 'solid-js';

/**
 * The phone's one-line "new version" notice: the Quewd mark, a short line, a
 * Reload text button and a small dismiss. It sits under the header, clear of
 * the composer and the keyboard. Computers offer the same update on the rail.
 */
export function UpdateNotice() {
  return (
    <Show when={updateNotice()}>
      {(update) => (
        <div
          class="pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 64px)' }}
        >
          <div
            role="status"
            data-update-notice
            class="menu-surface pointer-events-auto flex h-11 max-w-full items-center gap-2 rounded-full! pl-3.5 pr-1.5 text-sm"
          >
            <QuewdLogo class="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span class="truncate">{t('nav.updateNewVersionShort')}</span>
            <Button
              variant="link"
              size="sm"
              class="shrink-0 font-semibold"
              onClick={() => update().reload()}
            >
              {t('nav.updateReload')}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              class="-ml-1 shrink-0"
              aria-label={t('common.dismiss')}
              onClick={dismissUpdateNotice}
            >
              <CloseIcon class="size-3.5" />
            </Button>
          </div>
        </div>
      )}
    </Show>
  );
}
