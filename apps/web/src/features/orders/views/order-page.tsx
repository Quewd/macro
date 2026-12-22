import { uploadAttachmentDocuments } from '@app/features/email-compose/upload-documents';
import { quewdOrderFileUrl } from '@app/features/quewd-data/api';
import { t } from '@app/lib/i18n';
import { PullToRefresh } from '@components/app/mobile/PullToRefresh';
import { refetchQueries } from '@components/app/mobile/pull-refresh-start';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { toast } from '@core/component/Toast/Toast';
import { fileTypeToBlockName } from '@core/constant/allBlocks';
import { fireAndForget } from '@core/util/fireAndForget';
import { catchToResult } from '@core/util/result';
import { openExternalUrl } from '@core/util/url';
import { queryClient } from '@queries/client';
import { Button } from '@ui/components/Button';
import { TextField } from '@ui/components/TextField';
import {
  createEffect,
  createSignal,
  For,
  Match,
  on,
  type ParentProps,
  Show,
  Switch,
} from 'solid-js';
import {
  counterparty,
  formatDate,
  formatDateTime,
  OrderStatusBadge,
  orderPrice,
} from '../components/order-parts';
import {
  type DeliveryFile,
  type OrderAction,
  type OrderDetail,
  orderErrorKey,
} from '../core/orders-model';
import { orderKeys } from '../queries/keys';
import {
  ordersApi,
  useOrderQuery,
  useOrderStepMutation,
  usePayMutation,
  useResumeMutation,
} from '../queries/orders';

const can = (order: OrderDetail, action: OrderAction) =>
  order.actions.includes(action);

const extension = (name: string) => name.split('.').pop()?.toLowerCase();

/** Tell the person why an order request failed. */
const alertFailure = (error: unknown) =>
  toast.alert(t(`orders.${orderErrorKey(error)}`));

function FileLink(props: { orderId: string; file: DeliveryFile }) {
  const layout = useSplitLayout();
  const open = async () => {
    if (props.file.kind === 'document') {
      const block = fileTypeToBlockName(extension(props.file.name));
      if (block) layout.openWithSplit({ type: block, id: props.file.refId });
      return;
    }
    // An old-site file opens through the order, for buyer and seller alike.
    const result = await quewdOrderFileUrl(props.orderId, props.file.refId);
    if (result.isErr()) {
      toast.alert(t('orders.fileUnavailable'));
      return;
    }
    openExternalUrl(result.value.url);
  };
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={props.file.kind === 'quewd_file' && !props.file.linked}
      onClick={() => fireAndForget(open(), 'orders.open-file')}
      data-testid="delivery-file"
    >
      <span class="max-w-60 truncate">{props.file.name}</span>
    </Button>
  );
}

function Section(props: ParentProps<{ title: string }>) {
  return (
    <section class="flex flex-col gap-3 rounded-xl border border-edge-muted bg-panel p-4">
      <h2 class="font-semibold text-ink text-sm">{props.title}</h2>
      {props.children}
    </section>
  );
}

/**
 * Upload the seller's files as their own private documents. The server
 * shares them with the buyer (view only) once the delivery is stored.
 */
async function uploadDeliveryFiles(files: File[]): Promise<DeliveryFile[]> {
  const uploaded = await uploadAttachmentDocuments(files);
  return uploaded.map((doc) => ({
    kind: 'document',
    refId: doc.documentId,
    name: doc.name,
    linked: false,
  }));
}

function Actions(props: { order: OrderDetail }) {
  const step = useOrderStepMutation();
  const [note, setNote] = createSignal('');
  const [files, setFiles] = createSignal<File[]>([]);
  const [uploading, setUploading] = createSignal(false);
  const [revising, setRevising] = createSignal(false);
  const id = () => props.order.id;
  const run = async (call: () => ReturnType<typeof ordersApi.accept>) => {
    const result = await catchToResult(() => step.mutateAsync(call));
    if (result.isErr()) alertFailure(result.error);
    else {
      setNote('');
      setFiles([]);
      setRevising(false);
    }
  };
  const deliver = async () => {
    setUploading(true);
    const uploaded = await catchToResult(() => uploadDeliveryFiles(files()));
    setUploading(false);
    if (uploaded.isErr()) {
      toast.alert(t('orders.actionFailed'));
      return;
    }
    await run(() => ordersApi.deliver(id(), note(), uploaded.value));
  };
  let picker: HTMLInputElement | undefined;
  return (
    <>
      <Show when={can(props.order, 'deliver')}>
        <Section title={t('orders.deliver')}>
          <TextField value={note()} onChange={setNote}>
            <TextField.Label>{t('orders.deliverNote')}</TextField.Label>
            <TextField.TextArea autoResize rows={3} />
          </TextField>
          <div class="flex flex-wrap items-center gap-2">
            <input
              ref={picker}
              type="file"
              multiple
              class="hidden"
              onChange={(event) =>
                setFiles([...(event.currentTarget.files ?? [])])
              }
            />
            <Button variant="outline" onClick={() => picker?.click()}>
              {t('orders.attachFiles')}
            </Button>
            <For each={files()}>
              {(file) => (
                <span class="max-w-60 truncate text-ink-muted text-xs">
                  {file.name}
                </span>
              )}
            </For>
            <Button
              class="ml-auto"
              disabled={
                uploading() ||
                step.isPending ||
                (files().length === 0 && note().trim() === '')
              }
              onClick={() => fireAndForget(deliver(), 'orders.deliver')}
              data-testid="order-deliver"
            >
              {uploading() ? t('orders.uploading') : t('orders.deliver')}
            </Button>
          </div>
        </Section>
      </Show>
      <Show
        when={
          can(props.order, 'accept') ||
          can(props.order, 'request_revision') ||
          can(props.order, 'cancel')
        }
      >
        <div class="flex flex-col gap-3">
          <Show when={revising()}>
            <TextField value={note()} onChange={setNote}>
              <TextField.Label>{t('orders.revisionNote')}</TextField.Label>
              <TextField.TextArea autoResize rows={3} />
            </TextField>
          </Show>
          <div class="flex flex-wrap gap-2">
            <Show when={can(props.order, 'accept')}>
              <Button
                variant="accent"
                disabled={step.isPending}
                onClick={() =>
                  fireAndForget(
                    run(() => ordersApi.accept(id())),
                    'orders.accept'
                  )
                }
                data-testid="order-accept"
              >
                {t('orders.accept')}
              </Button>
            </Show>
            <Show when={can(props.order, 'request_revision')}>
              <Button
                variant="outline"
                disabled={step.isPending || (revising() && !note().trim())}
                onClick={() =>
                  revising()
                    ? fireAndForget(
                        run(() => ordersApi.revision(id(), note())),
                        'orders.revision'
                      )
                    : setRevising(true)
                }
                data-testid="order-revision"
              >
                {t('orders.requestRevision')}
              </Button>
            </Show>
            <Show when={can(props.order, 'cancel')}>
              <Button
                variant="ghost"
                disabled={step.isPending}
                onClick={() =>
                  fireAndForget(
                    run(() => ordersApi.cancel(id())),
                    'orders.cancel'
                  )
                }
              >
                {t('orders.cancel')}
              </Button>
            </Show>
          </div>
        </div>
      </Show>
    </>
  );
}

function Thread(props: { order: OrderDetail }) {
  const step = useOrderStepMutation();
  const [draft, setDraft] = createSignal('');
  const send = async () => {
    const body = draft().trim();
    if (!body) return;
    const result = await catchToResult(() =>
      step.mutateAsync(() => ordersApi.message(props.order.id, body))
    );
    if (result.isOk()) setDraft('');
    else alertFailure(result.error);
  };
  return (
    <Section title={t('orders.messages')}>
      <Show
        when={props.order.messages.length > 0}
        fallback={
          <p class="text-ink-muted text-sm">{t('orders.noMessages')}</p>
        }
      >
        <ol class="flex flex-col gap-3">
          <For each={props.order.messages}>
            {(message) => (
              <Show
                when={message.authorRole !== 'system'}
                fallback={
                  <li
                    class="whitespace-pre-wrap text-center text-ink-muted text-xs"
                    data-testid="order-notice"
                  >
                    {message.body} · {formatDateTime(message.createdAt)}
                  </li>
                }
              >
                <li class="flex flex-col gap-0.5" data-testid="order-message">
                  <span class="text-ink-muted text-xs">
                    {message.authorRole === props.order.role
                      ? t('orders.you')
                      : message.authorName}{' '}
                    · {formatDateTime(message.createdAt)}
                  </span>
                  <p class="whitespace-pre-wrap text-ink text-sm">
                    {message.body}
                  </p>
                </li>
              </Show>
            )}
          </For>
        </ol>
      </Show>
      <Show when={can(props.order, 'message')}>
        <div class="flex items-end gap-2">
          <TextField class="flex-1" value={draft()} onChange={setDraft}>
            <TextField.TextArea
              autoResize
              rows={1}
              aria-label={t('orders.messagePlaceholder')}
              placeholder={t('orders.messagePlaceholder')}
            />
          </TextField>
          <Button
            disabled={step.isPending || !draft().trim()}
            onClick={() => fireAndForget(send(), 'orders.message')}
            data-testid="order-send"
          >
            {t('orders.send')}
          </Button>
        </div>
      </Show>
    </Section>
  );
}

function Deliveries(props: { order: OrderDetail }) {
  return (
    <Section title={t('orders.deliveries')}>
      <Show
        when={props.order.deliveries.length > 0}
        fallback={
          <p class="text-ink-muted text-sm">{t('orders.noDeliveries')}</p>
        }
      >
        <For each={[...props.order.deliveries].reverse()}>
          {(delivery) => (
            <div class="flex flex-col gap-2" data-testid="order-delivery">
              <span class="text-ink-muted text-xs">
                {t('orders.delivery', { number: delivery.sequence })} ·{' '}
                {formatDateTime(delivery.createdAt)}
              </span>
              <Show when={delivery.message}>
                <p class="whitespace-pre-wrap text-ink text-sm">
                  {delivery.message}
                </p>
              </Show>
              <div class="flex flex-wrap gap-2">
                <For each={delivery.files}>
                  {(file) => <FileLink orderId={props.order.id} file={file} />}
                </For>
              </div>
            </div>
          )}
        </For>
      </Show>
      <Show when={props.order.revisions.length > 0}>
        <h3 class="pt-2 font-semibold text-ink-muted text-xs">
          {t('orders.revisions')}
        </h3>
        <For each={props.order.revisions}>
          {(revision) => (
            <p class="whitespace-pre-wrap text-ink text-sm">
              <span class="text-ink-muted text-xs">
                {formatDateTime(revision.createdAt)} ·{' '}
              </span>
              {revision.note}
            </p>
          )}
        </For>
      </Show>
    </Section>
  );
}

function PayBanner(props: { order: OrderDetail; returned: boolean }) {
  const resume = useResumeMutation();
  const payNow = async () => {
    const result = await catchToResult(() =>
      resume.mutateAsync(props.order.id)
    );
    if (result.isErr()) {
      // Conflict: paid meanwhile, or PayPal no longer takes this payment.
      if (orderErrorKey(result.error) === 'error_changed')
        toast.alert(t('orders.pay_unavailable'));
      else alertFailure(result.error);
      return;
    }
    window.location.assign(result.value.approveUrl);
  };
  return (
    <Show when={props.order.status === 'awaiting_payment'}>
      <div
        class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-edge-muted bg-panel px-4 py-3"
        data-testid="order-pay-banner"
      >
        <p class="text-ink-muted text-sm">
          {props.returned ? t('orders.pay_waiting') : t('orders.checkout_note')}
        </p>
        <Show when={props.order.role === 'buyer' && !props.returned}>
          <Button
            variant="primary"
            size="sm"
            disabled={resume.isPending}
            onClick={() => fireAndForget(payNow(), 'orders.pay-resume')}
            data-testid="order-pay-now"
          >
            {t('orders.payNow')}
          </Button>
        </Show>
      </div>
    </Show>
  );
}

/**
 * /app/orders/:id: the order's status, brief, messages, deliveries and
 * revisions, with the steps the caller's side may take. Back from PayPal
 * (`?paypal=return`) it captures the payment at once.
 */
export function OrderPage(props: {
  id: string;
  paypal: 'return' | 'cancel' | null;
}) {
  // Back from PayPal: reread until PayPal's confirmation lands.
  const order = useOrderQuery(
    () => props.id,
    () => props.paypal === 'return'
  );
  const pay = usePayMutation();
  const loaded = () => (!order.isPending && order.data ? order.data : null);
  useSplitDisplayName(() => loaded()?.title ?? t('orders.title'));
  const confirmPayment = async () => {
    const result = await catchToResult(() => pay.mutateAsync(props.id));
    if (result.isErr()) toast.alert(t('orders.pay_failed'));
  };
  createEffect(
    on(
      () => props.paypal,
      (paypal) => {
        if (paypal === 'cancel') toast.alert(t('orders.pay_canceled'));
        if (paypal !== 'return') return;
        fireAndForget(confirmPayment(), 'orders.pay-return');
      }
    )
  );
  const [scroller, setScroller] = createSignal<HTMLDivElement>();
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        {/* The order, its messages and deliveries read again. */}
        <PullToRefresh
          scrollContainer={scroller}
          onRefresh={() =>
            refetchQueries(queryClient, [orderKeys.detail(props.id).queryKey])
          }
        />
        <div
          ref={setScroller}
          class="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-6 touch:h-full touch:overflow-y-auto touch:pt-(--mobile-content-inset-top)"
          data-testid="order-page"
        >
          <Switch>
            <Match when={order.isPending || pay.isPending}>
              <Show when={pay.isPending}>
                <p class="text-ink-muted text-sm">
                  {t('orders.pay_confirming')}
                </p>
              </Show>
              <div class="skeleton-shimmer h-24 rounded-xl bg-skeleton" />
              <div class="skeleton-shimmer h-48 rounded-xl bg-skeleton" />
            </Match>
            <Match when={!loaded()}>
              <p class="text-ink-muted text-sm">{t('orders.loadFailed')}</p>
            </Match>
            <Match when={loaded()}>
              {(detail) => (
                <>
                  <header class="flex flex-col gap-2">
                    <div class="flex flex-wrap items-center gap-2">
                      <h1 class="font-semibold text-ink text-xl">
                        {detail().title}
                      </h1>
                      <OrderStatusBadge status={detail().status} />
                    </div>
                    <p class="text-ink-muted text-sm">
                      {detail().packageTitle} · {counterparty(detail())} ·{' '}
                      {orderPrice(detail())}
                      <Show when={detail().words}>
                        {(words) => (
                          <> · {t('orders.words', { count: words() })}</>
                        )}
                      </Show>
                    </p>
                    <p class="text-ink-muted text-xs">
                      <Show when={detail().dueAt}>
                        {(due) => (
                          <>{t('orders.due', { date: formatDate(due()) })} · </>
                        )}
                      </Show>
                      {t('orders.revisionsLeft', {
                        used: detail().revisionsUsed,
                        allowed: detail().revisionsAllowed,
                      })}
                    </p>
                  </header>
                  <PayBanner
                    order={detail()}
                    returned={props.paypal === 'return'}
                  />
                  <Actions order={detail()} />
                  <Show when={detail().brief}>
                    <Section title={t('orders.brief')}>
                      <p class="whitespace-pre-wrap text-ink text-sm">
                        {detail().brief}
                      </p>
                    </Section>
                  </Show>
                  <Deliveries order={detail()} />
                  <Thread order={detail()} />
                </>
              )}
            </Match>
          </Switch>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
