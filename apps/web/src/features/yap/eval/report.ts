// Run: bun src/features/yap/eval/report.ts
// Prints, per sample, what the guard says a faithful and a lossy rewrite miss.
import { missingFacts } from '../core/guard';
import { YAP_SAMPLES } from './samples';

for (const sample of YAP_SAMPLES) {
  const good = missingFacts(sample.source, sample.good).map((f) => f.text);
  const bad = missingFacts(sample.source, sample.bad.text).map((f) => f.text);
  console.log(
    `${sample.id}\n  faithful rewrite misses: ${JSON.stringify(good)}\n  lossy rewrite (drops ${sample.bad.drops}) caught as: ${JSON.stringify(bad)}`
  );
}
