/** An item Assets can offer while words are typed in its search. */
export type SearchCandidate<T> = {
  id: string;
  name: string;
  isFolder: boolean;
  item: T;
};

/**
 * The candidates whose names hold the typed words (case-insensitive), each
 * once, folders first, at most `max`. Empty words match nothing.
 */
export function matchSearchCandidates<T>(
  query: string,
  candidates: readonly SearchCandidate<T>[],
  max: number
): SearchCandidate<T>[] {
  const words = query.trim().toLocaleLowerCase();
  if (!words) return [];
  const seen = new Set<string>();
  const found: SearchCandidate<T>[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.id)) continue;
    if (!candidate.name.toLocaleLowerCase().includes(words)) continue;
    seen.add(candidate.id);
    found.push(candidate);
  }
  const folders = found.filter((candidate) => candidate.isFolder);
  const files = found.filter((candidate) => !candidate.isFolder);
  return [...folders, ...files].slice(0, max);
}
