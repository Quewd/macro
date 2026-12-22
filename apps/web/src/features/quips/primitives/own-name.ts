import { useUserId } from '@core/context/user';
import { getDisplayName, tryQuewdId } from '@core/user';

/** The name the server gives an account with no name of its own. */
export const UNNAMED_MEMBER = 'Quewd member';

/**
 * A name as the viewer should read it. Others with no name stay a Quewd
 * member (Quips never shows part of someone's email), but the viewer's own
 * posts and profile carry the name the rest of the app calls them by.
 */
export function useQuipName() {
  const userId = useUserId();
  const own = () =>
    getDisplayName(tryQuewdId(userId() ?? ''), { emailFallback: 'local-part' });
  return (name: string, mine: boolean): string =>
    mine && name === UNNAMED_MEMBER ? own() || name : name;
}
