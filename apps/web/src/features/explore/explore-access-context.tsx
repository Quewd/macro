import { createContext, useContext } from 'solid-js';
import type { exploreItemKey } from './core/explore-access';

/**
 * How Explore treats links that need an account. Inside the app the visitor is
 * signed in and every link opens; the public landing passes `requireAccount`,
 * which sends a signed-out visitor to Sign up instead.
 */
export interface ExploreAccess {
  /** Takes the item's key ({@link exploreItemKey}). */
  requireAccount?: (itemKey: string) => void;
}

const ExploreAccessContext = createContext<ExploreAccess>({});

export const ExploreAccessProvider = ExploreAccessContext.Provider;

export function useExploreAccess(): ExploreAccess {
  return useContext(ExploreAccessContext);
}
