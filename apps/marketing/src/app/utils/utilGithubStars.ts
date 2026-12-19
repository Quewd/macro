import { createSignal } from 'solid-js';

/**
 * The star count stays empty: the public repository's stars belong to the original upstream project,
 * and Quewd shows no figure that is not its own.
 */
const [githubStars] = createSignal<number | null>(null);

export function ensureGithubStars() {}

export function formatStarCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return count.toLocaleString('en-US');
}

export { githubStars };
