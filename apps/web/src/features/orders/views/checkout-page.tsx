import { findListing } from '@app/features/public-site/core/public-pages-model';
import { loadListings } from '@app/features/public-site/data/public-data';
import { t } from '@app/lib/i18n';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { fireAndForget } from '@core/util/fireAndForget';
import { catchToResult } from '@core/util/result';
import { getWebOrigin } from '@core/util/webOrigin';
import { Button } from '@ui/components/Button';
import { Tabs } from '@ui/components/Tabs';
import { TextField } from '@ui/components/TextField';
import { createMemo, createResource, createSignal, Show } from 'solid-js';
import { money } from '../components/order-parts';
import { priceCents } from '../core/orders-model';
import { useCheckoutMutation } from '../queries/orders';

/**
 * /app/checkout/:store/:listing: pick a package, size the script, write the
 * brief, then pay on PayPal. The total shown mirrors the server's price; the
 * server prices the order itself.
 */
export function CheckoutPage(props: {
  store: string;
  listing: string;
  packageKey: string | null;
  words: number | null;
}) {
  useSplitDisplayName(() => t('orders.checkout_title'));
  const [listings] = createResource(loadListings);
  const listing = createMemo(() => {
    const all = listings();
    return all ? findListing(all, props.store, props.listing) : undefined;
  });
  const [selected, setSelected] = createSignal(props.packageKey);
  const pack = () => {
    const packages = listing()?.packages ?? [];
    return (
      packages.find((entry) => entry.key === selected()) ?? packages[0] ?? null
    );
  };
  const [typedWords, setWords] = createSignal<number | null>(props.words);
  const words = () => typedWords() ?? pack()?.wordPricing?.includedWords ?? 0;
  const [brief, setBrief] = createSignal('');
  const [failed, setFailed] = createSignal(false);
  const checkout = useCheckoutMutation();
  const wordsUsed = () => (pack()?.wordPricing ? words() : null);
  const total = () => {
    const current = pack();
    return current
      ? priceCents(current.priceCents, words(), current.wordPricing)
      : 0;
  };
  const currency = () => listing()?.currency ?? 'USD';
  const startCheckout = async () => {
    const current = pack();
    if (!current) return;
    setFailed(false);
    const result = await catchToResult(() =>
      checkout.mutateAsync({
        storeSlug: props.store,
        listingSlug: props.listing,
        packageKey: current.key,
        words: wordsUsed(),
        brief: brief(),
        returnUrl: `${getWebOrigin()}/app/orders`,
      })
    );
    if (result.isErr()) {
      setFailed(true);
      return;
    }
    // PayPal's page; it returns to /app/orders/<id>?paypal=return.
    window.location.assign(result.value.approveUrl);
  };
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div
          class="mx-auto flex w-full max-w-xl flex-col gap-5 px-4 py-6 touch:pt-(--mobile-content-inset-top)"
          data-testid="checkout-page"
        >
          <h1 class="font-semibold text-ink text-xl">
            {t('orders.checkout_title')}
          </h1>
          <Show
            when={!listings.loading}
            fallback={
              <div class="skeleton-shimmer h-72 rounded-xl bg-skeleton" />
            }
          >
            <Show
              when={listing() && pack()}
              fallback={
                <p class="text-ink-muted text-sm">
                  {t('orders.checkout_notFound')}
                </p>
              }
            >
              <section class="flex flex-col gap-4 rounded-xl border border-edge-muted bg-panel p-4">
                <div class="flex flex-col gap-1">
                  <span class="font-semibold text-ink text-sm">
                    {listing()?.title}
                  </span>
                  <span class="text-ink-muted text-xs">
                    {t('orders.checkout_delivery', {
                      days: pack()?.deliveryDays ?? 0,
                    })}
                  </span>
                </div>
                <Show when={(listing()?.packages.length ?? 0) > 1}>
                  <Tabs
                    aria-label={t('orders.checkout_package')}
                    fullWidth
                    touch="segmented"
                    options={(listing()?.packages ?? []).map((entry) => ({
                      value: entry.key,
                      label: entry.title.split(' — ')[0] ?? entry.title,
                    }))}
                    value={pack()?.key ?? ''}
                    onChange={setSelected}
                  />
                </Show>
                <Show when={pack()?.wordPricing}>
                  {(pricing) => (
                    <TextField
                      value={String(words())}
                      onChange={(value) =>
                        setWords(Math.max(0, Math.floor(Number(value) || 0)))
                      }
                    >
                      <TextField.Label>
                        {t('orders.checkout_words')}
                      </TextField.Label>
                      <TextField.Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        data-testid="checkout-words"
                      />
                      <TextField.Description>
                        {t('orders.checkout_wordsHint', {
                          included: pricing().includedWords,
                          step: pricing().wordsPerIncrement,
                          price: money(
                            pricing().pricePerIncrementCents,
                            currency()
                          ),
                        })}
                      </TextField.Description>
                    </TextField>
                  )}
                </Show>
                <TextField value={brief()} onChange={setBrief}>
                  <TextField.Label>
                    {t('orders.checkout_brief')}
                  </TextField.Label>
                  <TextField.TextArea
                    autoResize
                    rows={4}
                    placeholder={t('orders.checkout_briefPlaceholder')}
                    data-testid="checkout-brief"
                  />
                </TextField>
                <div class="flex items-center justify-between border-edge-muted border-t pt-4">
                  <span class="text-ink-muted text-sm">
                    {t('orders.checkout_total')}
                  </span>
                  <span
                    class="font-semibold text-ink text-xl tabular-nums"
                    data-testid="checkout-total"
                  >
                    {money(total(), currency())}
                  </span>
                </div>
                <Button
                  variant="accent"
                  size="lg"
                  fullWidth
                  disabled={checkout.isPending}
                  onClick={() =>
                    fireAndForget(startCheckout(), 'orders.checkout')
                  }
                  data-testid="checkout-pay"
                >
                  {checkout.isPending
                    ? t('orders.checkout_paying')
                    : t('orders.checkout_pay')}
                </Button>
                <Show when={failed()}>
                  <p class="text-danger text-sm" role="alert">
                    {t('orders.checkout_failed')}
                  </p>
                </Show>
                <p class="text-ink-muted text-xs">
                  {t('orders.checkout_note')}
                </p>
              </section>
            </Show>
          </Show>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
