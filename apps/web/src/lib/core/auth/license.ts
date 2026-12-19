import { useLicenseStatus } from '@core/context/user';
import { createMemo } from 'solid-js';
import { serverListsPaidModels } from './server-entitlement';

export function useHasPaidAccess() {
  const licenseStatus = useLicenseStatus();
  return createMemo((): boolean => {
    const status = licenseStatus();
    // An account the operator listed has no license but the server serves it
    // every model, so it reads as paid and does not default to the free model.
    return (
      status === 'trialing' || status === 'active' || serverListsPaidModels()
    );
  });
}
