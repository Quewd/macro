import { Model } from '@core/component/AI/constant/model';

/** Q.'s model unless the person picks another. */
export const Q_DEFAULT_MODEL: Model = Model.sonnet55;

const KEY = 'quewd:q-model-defaulted:';

/**
 * The model to move a Q. thread to as it opens, if any: a thread on the free
 * default (Gemini 4 Hydrogen) moves to Q.'s once, the first time it opens on a
 * paid plan. Sonnet is paid-only (the backend refuses it on the free plan), so
 * a free thread stays and moves after an upgrade. Any other model was picked
 * by the person, and stays.
 */
export function qModelToApply(
  sessionId: string,
  model: string | null | undefined,
  hasPaidAccess: boolean
): Model | undefined {
  if (!model || !hasPaidAccess) return undefined;
  if (localStorage.getItem(KEY + sessionId)) return undefined;
  localStorage.setItem(KEY + sessionId, '1');
  return model === Model.gemini4Hydrogen ? Q_DEFAULT_MODEL : undefined;
}

/**
 * The model to name in iQ's menu as "Powered by", if any. iQ picks its own
 * model (Q_DEFAULT_MODEL on a paid plan, Gemini 4 Hydrogen on Free) and says
 * nothing about it; a model the person chose, or one from their own Claude or
 * ChatGPT, is theirs and is named.
 */
export function qPoweredByModel(
  model: string | null | undefined,
  hasPaidAccess: boolean
): string | undefined {
  if (!model) return undefined;
  const own = hasPaidAccess ? Q_DEFAULT_MODEL : Model.gemini4Hydrogen;
  // A runtime may report the model without its provider prefix.
  const bare = (id: string) => id.slice(id.lastIndexOf('/') + 1);
  return bare(model) === bare(own) ? undefined : model;
}
