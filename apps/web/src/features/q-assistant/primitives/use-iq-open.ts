import { globalSplitManager } from '@app/signal/splitLayout';
import { useUserId } from '@core/context/user';
import { iqOpen, isIqContent } from './iq-open';
import { qThreadId } from './q-thread';

/** Whether iQ's thread is the page in front, inside Home or on its own. */
export function useIqOpen(): () => boolean {
  const userId = useUserId();
  return () =>
    iqOpen() ||
    isIqContent(
      globalSplitManager()?.activeSplit()?.content(),
      qThreadId(userId())
    );
}
