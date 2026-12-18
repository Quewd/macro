import { lazyNamed } from '@core/util/lazyNamed';
import { Suspense } from 'solid-js';
import type { EmailDraftComposerProps } from './DraftComposer';

// The composer pulls in the email renderer; it loads with the first draft shown.
const LazyEmailDraftComposer = lazyNamed(
  () => import('./DraftComposer'),
  'EmailDraftComposer'
);

export function EmailDraftComposer(props: EmailDraftComposerProps) {
  return (
    <Suspense>
      <LazyEmailDraftComposer {...props} />
    </Suspense>
  );
}
