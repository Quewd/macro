import { lazyNamed } from '@core/util/lazyNamed';
import { Suspense } from 'solid-js';
import type { CalendarDraftComposerProps } from './DraftComposer';

// Loads with the first calendar draft shown, not with the app.
const LazyCalendarDraftComposer = lazyNamed(
  () => import('./DraftComposer'),
  'CalendarDraftComposer'
);

export function CalendarDraftComposer(props: CalendarDraftComposerProps) {
  return (
    <Suspense>
      <LazyCalendarDraftComposer {...props} />
    </Suspense>
  );
}
