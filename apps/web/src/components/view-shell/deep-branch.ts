/** From this level on a folder branch steps in by less. */
const DEEP_LEVEL = 2;

/**
 * The class of a folder tree's branch at `depth` (0 for a top folder). The
 * first levels step in by the usual icon slot; deeper ones by a third of it,
 * so a name eight folders down still has most of the row.
 */
export const deepBranchClass = (depth: number): string | undefined =>
  depth >= DEEP_LEVEL ? 'pl-2 before:left-1' : undefined;
