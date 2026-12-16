import { isLoopback } from '@core/util/localStorageUrl';

/**
 * Whether Usage shows its developer tools. The website and the desktop app
 * are development-mode builds too, so the mode alone does not tell: the page
 * must also be open on the computer that serves it.
 */
export function showsDeveloperTools(page: {
  dev: boolean;
  desktopApp: boolean;
  hostname: string;
}): boolean {
  return page.dev && !page.desktopApp && isLoopback(page.hostname);
}
