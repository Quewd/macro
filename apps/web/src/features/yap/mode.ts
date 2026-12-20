/**
 * What happens to spoken words before they land in the composer:
 * - plain: the raw transcript (the mic).
 * - yap: the shortest version that keeps every fact, name and decision (the
 *   wave button).
 * - assist: a structured iQ prompt (goal, constraints, context, skills). No
 *   composer button starts it now; the processing pipeline still handles it.
 */
export type VoiceMode = 'plain' | 'yap' | 'assist';
