import { createEffect } from 'solid-js';

// The favicon is the Quewd glass icon badge with the swirl.
export function utilFaviconEffect() {
  createEffect(() => {
    const elementFavicon = document.getElementById('favicon')!;
    elementFavicon.setAttribute('href', '/quewd-favicon.svg');
  });
}
