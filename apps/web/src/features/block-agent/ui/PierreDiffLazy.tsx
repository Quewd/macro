import { lazyNamed } from '@core/util/lazyNamed';
import { Suspense } from 'solid-js';
import type { PierreDiff as PierreDiffComponent } from './PierreDiff';

// Syntax highlighting (shiki) and the diff renderer load with the first diff shown.
const LazyPierreDiff = lazyNamed(() => import('./PierreDiff'), 'PierreDiff');

export function PierreDiff(props: Parameters<typeof PierreDiffComponent>[0]) {
  return (
    <Suspense>
      <LazyPierreDiff {...props} />
    </Suspense>
  );
}
