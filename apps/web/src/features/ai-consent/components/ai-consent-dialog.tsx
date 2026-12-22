import { t } from '@app/lib/i18n';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { Button, Dialog } from '@ui';
import { CollapseTransition } from '@ui/components/CollapseTransition';
import { createSignal } from 'solid-js';
import { AI_PROVIDERS } from '../core/ai-consent';
import type { AiConsentGate } from '../primitives/create-ai-consent-gate';

/**
 * The one-time ask before anything goes to an AI provider (App Store
 * guideline 5.1.2(i): say who gets the data and ask first). One short line
 * says what goes where and why; "Details" opens the full provider list and
 * the privacy policy; Agree is the one blue button.
 */
export function AiConsentDialog(props: { gate: AiConsentGate }) {
  const [details, setDetails] = createSignal(false);
  return (
    <Dialog
      open={props.gate.open()}
      onOpenChange={(open) => {
        if (!open) props.gate.decline();
      }}
      position="center"
      animate
      keepOpenOnNavigation
      class="w-[min(22rem,calc(100vw-2rem))]"
    >
      <div data-ai-consent="" class="flex flex-col gap-4 p-5">
        <div class="flex flex-col gap-1.5">
          <Dialog.Title class="text-base font-semibold text-ink">
            {t('aiConsent.title')}
          </Dialog.Title>
          <Dialog.Description class="text-sm leading-5 text-ink-muted">
            {t('aiConsent.summary')}
          </Dialog.Description>
        </div>
        <div class="flex flex-col">
          <Button
            variant="ghost"
            size="sm"
            class="-ml-2 self-start"
            aria-expanded={details()}
            onClick={() => setDetails((open) => !open)}
          >
            {t('aiConsent.details')}
            <CaretDownIcon
              class="size-3.5 shrink-0 transition-transform"
              classList={{ 'rotate-180': details() }}
            />
          </Button>
          <CollapseTransition open={details()}>
            <div
              data-ai-consent-details=""
              class="flex flex-col gap-1.5 pt-1 text-xs leading-4.5 text-ink-muted"
            >
              <p>
                {t('aiConsent.providers', {
                  providers: AI_PROVIDERS.join(', '),
                })}
              </p>
              <p>{t('aiConsent.purpose')}</p>
              <a
                href="/privacy"
                target="_blank"
                rel="noopener"
                class="self-start text-link underline underline-offset-2"
              >
                {t('aiConsent.privacy')}
              </a>
            </div>
          </CollapseTransition>
        </div>
        <div class="flex flex-col gap-2">
          <Button
            variant="primary"
            finish="brand"
            size="lg"
            fullWidth
            onClick={() => props.gate.accept()}
          >
            {t('aiConsent.agree')}
          </Button>
          <Button
            variant="ghost"
            size="lg"
            fullWidth
            onClick={() => props.gate.decline()}
          >
            {t('aiConsent.notNow')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
