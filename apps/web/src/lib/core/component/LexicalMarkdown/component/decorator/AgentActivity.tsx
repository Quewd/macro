import { lazyNamed } from '@core/util/lazyNamed';
import type { AgentActivityDecoratorProps } from '@quewd/lexical-core';
import { type Component, Suspense } from 'solid-js';

// The activity view (diffs, code results) loads with the first agent reply shown.
const AgentActivityView = lazyNamed(
  () => import('@app/features/agent-activity/agent-activity'),
  'AgentActivity'
);

/** The steps of an agent's reply, live where the session is readable. */
export const AgentActivity: Component<AgentActivityDecoratorProps> = (
  props
) => (
  <Suspense>
    <AgentActivityView
      agentSessionId={props.agentSessionId}
      turn={props.turn}
      segment={props.segment}
      rows={props.rows}
      sealed={props.sealed}
    />
  </Suspense>
);
