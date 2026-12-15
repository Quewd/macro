import { useSplitLayout } from '@components/app/split-layout/layout';
import { useOrderScripts } from '../queries/scripts';

/**
 * The way into the teleprompter. Only its owner has one: it is there once the
 * server has answered this account, and everyone else is refused.
 */
export function useTeleprompterEntry() {
  const layout = useSplitLayout();
  const orders = useOrderScripts();
  return {
    available: () => orders.scripts() !== undefined,
    open: () => layout.openWithSplit({ type: 'component', id: 'teleprompter' }),
  };
}
