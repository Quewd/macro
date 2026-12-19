import type { YapModelCalls } from '../core/engine';

/** A scripted model: condenses the fixture thread, proves the UI path. */
const ANSWER =
  "AllSet (Todd Anderson) needs 4 revised cuts by Friday, Nov 27, 3 PM. Budget $1,500; he won't approve more. No music unless Todd signs off.";

async function answer() {
  await new Promise((resolve) => setTimeout(resolve, 150));
  return ANSWER;
}

export const yapModelCalls: YapModelCalls = {
  async *stream() {
    yield await answer();
  },
  generate: answer,
};
