import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { catchToResult } from '@core/util/result';
import { Button } from '@ui/components/Button';
import { Show } from 'solid-js';
import { type OrderView, orderErrorKey } from '../core/orders-model';
import { ordersApi, useOrderStepMutation } from '../queries/orders';

/**
 * Legacy "Waiting for brief" (QuewTaskDetailClient RequirementsBanner): while
 * a paid order waits on the buyer's brief, its seller sees who it waits on,
 * "Send reminder" (once per order: "Sending reminder…", then "Reminder sent"
 * and disabled) and "Skip brief", which starts the work now. On the order
 * page and the task page alike.
 */
export function BriefWaiting(props: { order: OrderView }) {
  const remind = useOrderStepMutation();
  const skip = useOrderStepMutation();
  const sent = () => Boolean(props.order.requirementsRemindedAt);
  const canRemind = () => props.order.actions.includes('remind_requirements');
  const canSkip = () => props.order.actions.includes('skip_requirements');
  const run = async (
    mutation: ReturnType<typeof useOrderStepMutation>,
    call: () => ReturnType<typeof ordersApi.remind>
  ) => {
    const result = await catchToResult(() => mutation.mutateAsync(call));
    if (result.isErr()) toast.alert(t(`orders.${orderErrorKey(result.error)}`));
  };
  return (
    <Show
      when={
        props.order.status === 'awaiting_requirements' &&
        (canRemind() || canSkip())
      }
    >
      <section
        aria-label={t('orders.briefWaitingLabel')}
        class="flex flex-col gap-3 rounded-[28px] border border-edge-muted bg-panel p-5 shadow-control"
        data-testid="order-brief-waiting"
      >
        <h2 class="font-semibold text-ink text-xl leading-[22px]">
          {t('orders.briefTitle')}
        </h2>
        <p
          class="text-ink-muted text-sm"
          data-testid="order-brief-waiting-text"
        >
          {sent()
            ? t('orders.briefReminderSent')
            : t('orders.briefWaitingBuyer')}
        </p>
        <div class="flex flex-col gap-2">
          <Show when={canRemind()}>
            <Button
              variant="outline"
              size="xl"
              class="w-full rounded-xl"
              disabled={remind.isPending || sent()}
              onClick={() =>
                fireAndForget(
                  run(remind, () => ordersApi.remind(props.order.id)),
                  'orders.remind'
                )
              }
              data-testid="order-send-reminder"
            >
              {remind.isPending
                ? t('orders.sendingReminder')
                : sent()
                  ? t('orders.reminderSent')
                  : t('orders.sendReminder')}
            </Button>
          </Show>
          <Show when={canSkip()}>
            <Button
              variant="secondary"
              size="xl"
              class="w-full rounded-xl"
              disabled={skip.isPending}
              onClick={() =>
                fireAndForget(
                  run(skip, () => ordersApi.skipRequirements(props.order.id)),
                  'orders.skip-brief'
                )
              }
              data-testid="order-skip-brief"
            >
              {skip.isPending
                ? t('orders.skippingBrief')
                : t('orders.skipBrief')}
            </Button>
          </Show>
        </div>
      </section>
    </Show>
  );
}
