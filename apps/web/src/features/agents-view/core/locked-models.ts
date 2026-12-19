import type { CatalogModelOption } from '@core/component/AI/component/input/modelCatalog';
import {
  FREE_MODELS,
  MODEL_PRETTYNAME,
  PAID_MODELS,
} from '@core/component/AI/constant/model';

/**
 * The picker's models with the ones the plan lacks added as locked rows, so a
 * free account sees what exists instead of one model. The server stays the
 * authority: it refuses a locked model, and a paid account is never shown any.
 * An empty catalog (loading, or a runtime without discovery) stays empty.
 *
 * The server decides what a plan holds, and an account it gives any model
 * beyond the free tier (a paid plan, or one the operator listed) already has
 * every model that runs, so only a free-tier-only catalog gains locked rows.
 */
export function withLockedModels(
  models: CatalogModelOption[],
  hasPaidAccess: boolean
): CatalogModelOption[] {
  if (hasPaidAccess || models.length === 0) return models;
  const freeTierOnly = models.every((model) =>
    (FREE_MODELS as readonly string[]).includes(model.id)
  );
  if (!freeTierOnly) return models;
  const listed = new Set(models.map((model) => model.id));
  const locked = PAID_MODELS.filter((id) => !listed.has(id)).map((id) => ({
    id,
    label: MODEL_PRETTYNAME[id],
    locked: true,
  }));
  return [...models, ...locked];
}
