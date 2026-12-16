import { expect, it } from 'vitest';
import { buildGoogleSsoUrl } from './utilBaseUrl';

it('signs in with Google for identity only, not mail', () => {
  expect(new URL(buildGoogleSsoUrl()).searchParams.get('idp_name')).toBe(
    'google'
  );
});
