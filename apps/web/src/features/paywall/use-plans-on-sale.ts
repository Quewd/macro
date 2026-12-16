import { useAiBillingPlansQuery } from '@queries/auth';
import { queryReadyGate } from '@queries/gate';
import { type PaidPlanTier, plansOnSale } from './plans';

/** The paid plans that can be bought, for screens that offer them. */
export function usePlansOnSale(): () => readonly PaidPlanTier[] {
  const plans = useAiBillingPlansQuery();
  return () =>
    plansOnSale(queryReadyGate(plans) ? plans.data.plans : undefined);
}
