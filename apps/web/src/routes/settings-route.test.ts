import { CHECKOUT_RETURN_SEARCH } from '@app/features/paywall/paypal-return';
import { expect, it } from 'vitest';
import { settingsRoute } from './routes';

it('keeps the checkout return query so Billing can confirm the payment', () => {
  expect(settingsRoute.externalSearch).toEqual(
    expect.arrayContaining([...CHECKOUT_RETURN_SEARCH])
  );
});
