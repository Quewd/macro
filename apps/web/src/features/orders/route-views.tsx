import { useRouteParams } from '@app/lib/split-router';
import { checkoutRoute, orderDetailRoute } from '@app/routes/routes';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { isNativeStore } from '@core/mobile/isNativeStore';
import { useSearchParams } from '@solidjs/router';
import { paypalReturn } from './core/orders-model';
import { CheckoutPage } from './views/checkout-page';
import { OrderPage } from './views/order-page';
import { OrdersPage } from './views/orders-page';

const one = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export const OrdersRouteView = withAuth(() => <OrdersPage />);

export const OrderRouteView = withAuth(() => {
  const params = useRouteParams(orderDetailRoute);
  const [search] = useSearchParams();
  return (
    <OrderPage
      id={params.orderId}
      paypal={paypalReturn(`?paypal=${one(search.paypal) ?? ''}`)}
    />
  );
});

export const CheckoutRouteView = withAuth(() => {
  // The store apps sell nothing, so a checkout link opens to a plain notice.
  if (isNativeStore())
    return <p class="p-6 text-sm text-ink-muted">Not available in this app.</p>;
  const params = useRouteParams(checkoutRoute);
  const [search] = useSearchParams();
  const words = () => {
    const value = Number(one(search.words));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
  };
  return (
    <CheckoutPage
      store={params.store}
      listing={params.listing}
      packageKey={one(search.package) ?? null}
      words={words()}
    />
  );
});
