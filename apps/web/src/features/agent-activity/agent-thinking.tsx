import { ActivityLine } from '@app/features/block-agent/ui';
import type { ActivityRowView } from './components/activity-rows';

const THINKING: ActivityRowView = {
  id: 'thinking',
  label: 'Thinking',
  status: 'running',
};

/**
 * A reply whose turn is running with no open run to show: the line a run
 * uses, so the reply never reads as finished while the agent works.
 */
export function AgentThinking() {
  return <ActivityLine steps={[THINKING]} />;
}
