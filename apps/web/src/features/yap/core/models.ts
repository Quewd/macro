import { throwOnErr } from '@core/util/result';
import { cognitionApiServiceClient } from '@service-cognition/client';
import type { YapModelCalls, YapModelParams } from './engine';

/** Every tap: fast and cheap. */
export const YAP_PRIMARY_MODEL = 'claude-haiku-4-5';
/** Haiku failure and the fidelity repair retry. */
export const YAP_FALLBACK_MODEL = 'claude-sonnet-5';

const OUTPUT_SCHEMA = {
  name: 'yap_result',
  description: 'The rewritten text and nothing else.',
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
} as const;

async function complete({
  model: tier,
  system,
  prompt,
}: YapModelParams): Promise<string> {
  const response = await throwOnErr(() =>
    cognitionApiServiceClient.structuredCompletion({
      model: tier === 'primary' ? YAP_PRIMARY_MODEL : YAP_FALLBACK_MODEL,
      prompt,
      additional_instructions: system,
      output_schema: OUTPUT_SCHEMA,
      thinking: 'low',
    })
  );
  if (response.outcome.status !== 'completed') {
    throw new Error('Yap did not complete');
  }
  const text = (response.outcome.result as { text?: unknown }).text;
  if (typeof text !== 'string' || !text.trim()) throw new Error('Empty Yap');
  return text;
}

/**
 * The cognition service's tool-free structured completion: the platform API
 * key route, never a user's plan credits. It answers whole, so `stream`
 * yields once.
 */
export const yapModelCalls: YapModelCalls = {
  async *stream(params) {
    yield await complete(params);
  },
  generate: complete,
};
