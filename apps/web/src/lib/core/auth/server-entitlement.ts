import { FREE_MODELS } from '@core/component/AI/constant/model';
import { createSignal } from 'solid-js';

const [serverListsPaidModels, setServerListsPaidModels] = createSignal(false);

/** True when the server listed a model beyond the free tier for this account. */
export { serverListsPaidModels };

/**
 * Whether a catalog the server returned carries a model the free plan lacks.
 * The server decides plan access (a paid plan, or an account the operator
 * listed), so a catalog like that means the account reads as paid.
 */
export function catalogGrantsPaid(
  models: readonly { id: string }[]
): boolean {
  return models.some(
    (model) => !(FREE_MODELS as readonly string[]).includes(model.id)
  );
}

/** Remember what the in-memory catalog said; only ever raises, never lowers. */
export function noteServerCatalog(models: readonly { id: string }[]) {
  if (catalogGrantsPaid(models)) setServerListsPaidModels(true);
}

/** Test seam: forget what the server said. */
export function resetServerEntitlement() {
  setServerListsPaidModels(false);
}
