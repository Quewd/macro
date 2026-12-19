import { SUPPORT_EMAIL } from '@app/features/public-site/site';
import { t } from '@app/lib/i18n';
import { Button, Dialog, Panel } from '@ui';
import type { CommunityRulesGate } from '../primitives/create-community-rules-gate';

/** The one-time rules sheet shown before an account's first quip. */
export function CommunityRulesDialog(props: { gate: CommunityRulesGate }) {
  return (
    <Dialog
      open={props.gate.open()}
      onOpenChange={(open) => {
        if (!open) props.gate.decline();
      }}
      position="center"
      class="w-120"
    >
      <Panel depth={2} class="rounded-xl">
        <Panel.Header class="px-6">
          <Dialog.Title class="text-ink text-sm font-semibold">
            {t('quips.rulesTitle')}
          </Dialog.Title>
        </Panel.Header>
        <Panel.Body class="p-6 font-sans flex flex-col gap-3">
          <Dialog.Description as="div" class="flex flex-col gap-3 text-sm">
            <p>{t('quips.rulesIntro')}</p>
            <ul class="list-disc pl-5 flex flex-col gap-1">
              <li>{t('quips.rulesNoHate')}</li>
              <li>{t('quips.rulesNoSexual')}</li>
              <li>{t('quips.rulesNoSpam')}</li>
            </ul>
            <p class="text-ink-muted">
              {t('quips.rulesReport', { email: SUPPORT_EMAIL })}
            </p>
          </Dialog.Description>
          <div class="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => props.gate.decline()}>
              {t('quips.rulesCancel')}
            </Button>
            <Button onClick={() => props.gate.accept()}>
              {t('quips.rulesAgree')}
            </Button>
          </div>
        </Panel.Body>
      </Panel>
    </Dialog>
  );
}
