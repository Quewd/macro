import { Button, Dialog, Panel } from '@ui';

/**
 * What the iPhone and Android apps show where the website offers an upgrade or
 * credits: the limit, when it resets, and nothing to buy. The store apps sell
 * nothing, so there is no price, no plan and no link to one.
 */
export function StoreLimitNotice(props: {
  open: boolean;
  onClose: () => void;
  /** ISO time the allowance resets, when known. */
  resetsAt?: string;
}) {
  const resets = () => {
    if (!props.resetsAt) return undefined;
    const date = new Date(props.resetsAt);
    return Number.isNaN(date.getTime())
      ? undefined
      : date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
  };
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => !open && props.onClose()}
      position="center"
      class="w-120"
    >
      <Panel depth={2} class="rounded-xl">
        <Panel.Header class="px-6">
          <Dialog.Title class="text-ink text-sm font-semibold">
            You've reached the limit for now
          </Dialog.Title>
        </Panel.Header>
        <Panel.Body class="p-6 font-sans flex flex-col gap-3">
          <Dialog.Description as="div" class="text-sm">
            <p>
              This feature has reached its limit for your account.
              {resets() ? ` It resets on ${resets()}.` : ' It resets soon.'}
            </p>
          </Dialog.Description>
          <div class="flex justify-end pt-2">
            <Button onClick={() => props.onClose()}>OK</Button>
          </div>
        </Panel.Body>
      </Panel>
    </Dialog>
  );
}
