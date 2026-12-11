import { Model } from '@core/component/AI/constant/model';

/** q.'s model unless the person picks another. */
export const Q_DEFAULT_MODEL: Model = Model.sonnet55;

const KEY = 'quewd:q-model-defaulted:';

/**
 * The model to move a q. thread to as it opens, if any: a thread on the free
 * default (Gemini 4 Hydrogen) moves to q.'s once, the first time it opens on a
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
