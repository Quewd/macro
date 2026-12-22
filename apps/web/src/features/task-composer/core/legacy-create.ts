import { SYSTEM_PROPERTY_IDS } from '@property/constants';
import type { ComposeTaskProps } from './types';

/** The only fields legacy's create sheet shows: who does it, and when. */
export const LEGACY_CREATE_PROPERTY_IDS: readonly string[] = [
  SYSTEM_PROPERTY_IDS.ASSIGNEES,
  SYSTEM_PROPERTY_IDS.DUE_DATE,
];

/**
 * Whether the composer opens as legacy's create sheet (brief, title, Assign,
 * Delivery time). Only a caller that asks for it gets it, and never one that
 * brings its own context: a project, a parent task, a template, a link back
 * to its source, or preset fields beyond Assign and Delivery time. Those
 * keep the full composer, so nothing is saved that the person can't see.
 */
export function usesLegacyCreate(
  props: Pick<
    ComposeTaskProps,
    | 'legacyCreate'
    | 'reminder'
    | 'initialProjectId'
    | 'composerContext'
    | 'createTask'
    | 'linkInSource'
  >,
  templateMode: boolean
): boolean {
  if (!(props.legacyCreate || props.reminder) || templateMode) return false;
  if (props.initialProjectId || props.createTask || props.linkInSource)
    return false;
  const context = props.composerContext;
  const presets = [
    ...(context?.visiblePropertyIds ?? []),
    ...Object.keys(context?.initialPropertyValues ?? {}),
  ];
  return presets.every((id) => LEGACY_CREATE_PROPERTY_IDS.includes(id));
}
