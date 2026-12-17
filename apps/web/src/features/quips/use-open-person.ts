import { useSplitLayout } from '@components/app/split-layout/layout';
import { useOpenDirectMessage } from '@core/util/open-direct-message';
import { lookupQuipsProfile } from '@queries/quips/quips';
import { profileContent } from './navigation';

/**
 * Opens a person's profile from their account id. An account with no profile
 * to show (a contact who has none, or a stranger) opens the conversation.
 */
export function useOpenPerson() {
  const { openWithSplit } = useSplitLayout();
  const openDirectMessage = useOpenDirectMessage();

  return async (
    userId: string,
    options: { preferNewSplit: boolean } = { preferNewSplit: false }
  ) => {
    let handle: string;
    try {
      ({ handle } = await lookupQuipsProfile(userId));
    } catch {
      await openDirectMessage(userId, { activate: true, ...options });
      return;
    }
    openWithSplit(profileContent(handle), { activate: true, ...options });
  };
}
