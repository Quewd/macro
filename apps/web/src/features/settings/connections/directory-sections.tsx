import type { JSX } from 'solid-js';

/** Integrations Quewd added most recently; the directory lists them as New. */
export const NEW_IN_DIRECTORY: ReadonlySet<string> = new Set([
  'granola',
  'outlook',
]);

/** A section title across the directory grid's columns. */
export function DirectoryHeading(props: { children: JSX.Element }) {
  return (
    <h2 class="col-span-full pt-5 pb-1 text-[13px] font-medium text-ink-muted">
      {props.children}
    </h2>
  );
}
