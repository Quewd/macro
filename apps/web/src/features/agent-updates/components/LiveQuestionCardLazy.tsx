import { lazyNamed } from '@core/util/lazyNamed';
import { Suspense } from 'solid-js';
import type { LiveQuestionCard as LiveQuestionCardComponent } from '../../agent-interactions/components/LiveElicitation';

// The elicitation forms pull in the tool composers; they load with the first question shown.
const LazyLiveQuestionCard = lazyNamed(
  () => import('../../agent-interactions/components/LiveElicitation'),
  'LiveQuestionCard'
);

export function LiveQuestionCard(
  props: Parameters<typeof LiveQuestionCardComponent>[0]
) {
  return (
    <Suspense>
      <LazyLiveQuestionCard {...props} />
    </Suspense>
  );
}
