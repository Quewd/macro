import { Button, Dialog, Panel } from '@ui';
import { For } from 'solid-js';
import { AI_PROVIDERS } from '../core/ai-consent';
import type { AiConsentGate } from '../primitives/create-ai-consent-gate';

/** The first-use notice: what goes to AI providers, which, and where to read more. */
export function AiConsentDialog(props: { gate: AiConsentGate }) {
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
            Before you use AI in Quewd
          </Dialog.Title>
        </Panel.Header>
        <Panel.Body class="p-6 font-sans flex flex-col gap-3">
          <Dialog.Description as="div" class="flex flex-col gap-3 text-sm">
            <p>
              When you ask iQ or another AI feature for something, Quewd sends
              what you submit for that request (your message, attached files and
              images, or recorded speech) to an AI provider to produce the
              answer.
            </p>
            <p>
              Providers we use:{' '}
              <For each={AI_PROVIDERS}>
                {(name, index) => (
                  <>
                    {index() > 0 ? ', ' : ''}
                    {name}
                  </>
                )}
              </For>
              . They process it for us and do not receive anything you do not
              submit. Do not submit information you are not allowed to share.
            </p>
            <p class="text-ink-muted">
              Details are in the{' '}
              <a
                href="/privacy"
                target="_blank"
                rel="noopener"
                class="underline underline-offset-2"
              >
                privacy policy
              </a>
              . You can stop at any time by not using AI features.
            </p>
          </Dialog.Description>
          <div class="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => props.gate.decline()}>
              Not now
            </Button>
            <Button onClick={() => props.gate.accept()}>
              Agree and continue
            </Button>
          </div>
        </Panel.Body>
      </Panel>
    </Dialog>
  );
}
