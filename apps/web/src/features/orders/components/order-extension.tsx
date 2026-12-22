import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { catchToResult } from '@core/util/result';
import { Button } from '@ui/components/Button';
import { DatePicker } from '@ui/components/DatePicker';
import { TextField } from '@ui/components/TextField';
import { formatDateValue } from '@ui/utils/date';
import { addDays } from 'date-fns';
import { createSignal, Match, Show, Switch } from 'solid-js';
import {
  extensionDueAt,
  type OrderView,
  orderErrorKey,
} from '../core/orders-model';
import { ordersApi, useOrderStepMutation } from '../queries/orders';
import { shortDate } from './order-stack';

/**
 * Legacy "Request more time" (rule O8). The seller asks for a later
 * delivery date with a reason; the buyer accepts or declines; with no answer
 * within 48 hours the site accepts it. One request at a time, on the order
 * page and the task page alike.
 */
export function OrderExtension(props: { order: OrderView }) {
  const step = useOrderStepMutation();
  const [asking, setAsking] = createSignal(false);
  const [day, setDay] = createSignal('');
  const [reason, setReason] = createSignal('');
  const canAsk = () => props.order.actions.includes('request_extension');
  const canDecide = () => props.order.actions.includes('decide_extension');
  const pending = () => props.order.extensionDueAt ?? null;
  const minDay = () =>
    props.order.dueAt
      ? formatDateValue(addDays(new Date(props.order.dueAt), 1))
      : '';
  const run = async (
    call: () => ReturnType<typeof ordersApi.decideExtension>
  ) => {
    const result = await catchToResult(() => step.mutateAsync(call));
    if (result.isErr()) {
      toast.alert(t(`orders.${orderErrorKey(result.error)}`));
      return false;
    }
    return true;
  };
  const send = async () => {
    const dueAt = extensionDueAt(props.order.dueAt, day());
    if (!dueAt) return;
    const sent = await run(() =>
      ordersApi.requestExtension(props.order.id, dueAt, reason().trim())
    );
    if (sent) {
      setAsking(false);
      setDay('');
      setReason('');
    }
  };
  return (
    <Show when={canAsk() || canDecide() || pending()}>
      <section
        aria-label={t('orders.extensionLabel')}
        class="flex flex-col gap-3 rounded-[28px] border border-edge-muted bg-panel p-5 shadow-control"
        data-testid="order-extension"
      >
        <Switch>
          <Match when={pending()}>
            {(date) => (
              <>
                <p
                  class="text-ink text-sm"
                  data-testid="order-extension-pending"
                >
                  {props.order.role === 'buyer'
                    ? t('orders.extensionPendingBuyer', {
                        name: props.order.sellerName,
                        date: shortDate(date()),
                      })
                    : t('orders.extensionPendingSeller', {
                        name: props.order.buyerName,
                        date: shortDate(date()),
                      })}
                </p>
                <Show when={props.order.extensionReason}>
                  {(text) => (
                    <p class="whitespace-pre-wrap text-ink-muted text-sm">
                      {t('orders.extensionReasonQuote', { reason: text() })}
                    </p>
                  )}
                </Show>
                <Show when={canDecide()}>
                  <div class="flex gap-2">
                    <Button
                      variant="primary"
                      size="xl"
                      class="flex-1 rounded-xl"
                      disabled={step.isPending}
                      onClick={() =>
                        fireAndForget(
                          run(() =>
                            ordersApi.decideExtension(props.order.id, true)
                          ),
                          'orders.extension-accept'
                        )
                      }
                      data-testid="order-extension-accept"
                    >
                      {t('orders.extensionAccept')}
                    </Button>
                    <Button
                      variant="outline"
                      size="xl"
                      class="flex-1 rounded-xl"
                      disabled={step.isPending}
                      onClick={() =>
                        fireAndForget(
                          run(() =>
                            ordersApi.decideExtension(props.order.id, false)
                          ),
                          'orders.extension-decline'
                        )
                      }
                      data-testid="order-extension-decline"
                    >
                      {t('orders.extensionDecline')}
                    </Button>
                  </div>
                </Show>
              </>
            )}
          </Match>
          <Match when={canAsk() && !asking()}>
            <Button
              variant="outline"
              size="xl"
              class="w-full rounded-xl"
              onClick={() => setAsking(true)}
              data-testid="order-extension-ask"
            >
              {t('orders.extensionAsk')}
            </Button>
          </Match>
          <Match when={canAsk()}>
            <h2 class="font-semibold text-ink text-xl leading-[22px]">
              {t('orders.extensionAsk')}
            </h2>
            <DatePicker
              aria-label={t('orders.extensionDate')}
              placeholder={t('orders.extensionDate')}
              value={day()}
              min={minDay()}
              onChange={setDay}
              data-testid="order-extension-date"
            />
            <TextField value={reason()} onChange={setReason}>
              <TextField.TextArea
                autoResize
                rows={2}
                maxLength={300}
                aria-label={t('orders.extensionReason')}
                placeholder={t('orders.extensionReason')}
                data-testid="order-extension-reason"
              />
            </TextField>
            <div class="flex gap-2">
              <Button
                variant="ghost"
                size="xl"
                class="flex-1 rounded-xl"
                onClick={() => setAsking(false)}
              >
                {t('orders.extensionCancel')}
              </Button>
              <Button
                variant="primary"
                size="xl"
                class="flex-1 rounded-xl"
                disabled={
                  step.isPending || !extensionDueAt(props.order.dueAt, day())
                }
                onClick={() => fireAndForget(send(), 'orders.extension')}
                data-testid="order-extension-send"
              >
                {step.isPending
                  ? t('orders.extensionSending')
                  : t('orders.extensionSend')}
              </Button>
            </div>
          </Match>
        </Switch>
      </section>
    </Show>
  );
}
