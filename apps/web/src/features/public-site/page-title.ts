import { createEffect } from 'solid-js';

/** Sets the tab title while a public page shows. */
export function usePageTitle(title: () => string | undefined) {
  createEffect(() => {
    const value = title();
    if (value) document.title = `${value} | Quewd`;
  });
}
