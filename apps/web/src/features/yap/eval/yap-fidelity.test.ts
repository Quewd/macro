import { describe, expect, it } from 'vitest';
import { missingFacts } from '../core/guard';
import { YAP_SAMPLES } from './samples';

/**
 * MUST NOT BREAK: if a Yap rewrite drops a name, number, date, link or decision
 * and the guard lets it through, Eric stops trusting Yap. The guard is what
 * decides what Yap may return, so it is tested against fixed samples.
 */
describe('Yap fidelity eval (fixed samples)', () => {
  it.each(YAP_SAMPLES)('$id: a faithful rewrite has no misses', (sample) => {
    expect(missingFacts(sample.source, sample.good).map((f) => f.text)).toEqual(
      []
    );
  });

  it.each(YAP_SAMPLES)(
    '$id: the lossy rewrite is caught, for exactly what it dropped',
    (sample) => {
      expect(
        missingFacts(sample.source, sample.bad.text).map((f) => f.text)
      ).toEqual(sample.bad.misses);
    }
  );

  it.each(YAP_SAMPLES)(
    '$id: every mustKeep item is in the source',
    (sample) => {
      for (const item of sample.mustKeep) {
        expect(sample.source.toLowerCase()).toContain(item.toLowerCase());
      }
    }
  );

  it('lists the misses per sample', () => {
    const report = YAP_SAMPLES.map((sample) => ({
      id: sample.id,
      goodMisses: missingFacts(sample.source, sample.good).map((f) => f.text),
      badMisses: missingFacts(sample.source, sample.bad.text).map(
        (f) => f.text
      ),
    }));
    // Printed so the proof run shows the misses; asserted above.
    console.info(JSON.stringify(report, null, 2));
    expect(report.every((r) => r.goodMisses.length === 0)).toBe(true);
  });
});
