import { globalSplitManager } from '@app/signal/splitLayout';
import { splitBackInterceptor } from './back-interceptor';
import { splitBackFallback } from './components/SplitBackButton';

/** Where Back goes when the pane has no history: the page's section. */
export function shellBackFallback() {
  const content = globalSplitManager()?.activeSplit()?.content();
  return content ? splitBackFallback(content) : undefined;
}

/** Whether the shell's Back button has somewhere to go. */
export function canShellGoBack() {
  return Boolean(
    globalSplitManager()?.activeSplit()?.canGoBack() || shellBackFallback()
  );
}

/**
 * What the shell's Back button does, for anyone (an agent's `back` command)
 * that should go back the same way: an open overlay closes first, then the
 * active pane steps back in its history, and a cold link to an item goes to
 * its section (the nav map). Returns whether anything happened.
 */
export function shellGoBack(): boolean {
  if (splitBackInterceptor()?.()) return true;
  const split = globalSplitManager()?.activeSplit();
  if (!split) return false;
  if (split.canGoBack()) {
    split.goBack();
    return true;
  }
  const next = shellBackFallback();
  if (!next) return false;
  split.replace({ next, mergeHistory: true });
  return true;
}
