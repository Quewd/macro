import { FREE_DEFAULT_MODEL } from '@core/component/AI/constant';
import { ThrownResultError, throwOnErr } from '@core/util/result';
import { cognitionApiServiceClient } from '@service-cognition/client';
import type { YapModelCalls, YapModelParams } from './engine';

/** Every tap: fast and cheap. */
export const YAP_PRIMARY_MODEL = 'anthropic/claude-haiku-5-5';
/** Haiku failure and the fidelity repair retry. */
export const YAP_FALLBACK_MODEL = 'anthropic/claude-sonnet-5-5';
/** The one model every plan may use; Yap runs for everyone. */
export const YAP_FREE_MODEL = FREE_DEFAULT_MODEL;

/** Models this session learned the account may not use (the server said 403). */
const denied = new Set<string>();
export const resetDeniedYapModels = () => denied.clear();

const isNoAccess = (error: unknown) =>
  error instanceof ThrownResultError
    ? error.errors.some((e) =>
        /no access|FORBIDDEN|403/i.test(`${e.code} ${e.message}`)
      )
    : /no access|403/i.test(
        error instanceof Error ? error.message : String(error)
      );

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

async function ask(model: string, system: string, prompt: string) {
  return throwOnErr(() =>
    cognitionApiServiceClient.structuredCompletion({
      model,
      prompt,
      additional_instructions: system,
      output_schema: OUTPUT_SCHEMA,
      thinking: 'low',
    })
  );
}

/** The tier's model; a plan without it falls through to the free model. */
async function complete({
  model: tier,
  system,
  prompt,
}: YapModelParams): Promise<string> {
  const wanted = tier === 'primary' ? YAP_PRIMARY_MODEL : YAP_FALLBACK_MODEL;
  let response: Awaited<ReturnType<typeof ask>> | undefined;
  if (!denied.has(wanted)) {
    try {
      response = await ask(wanted, system, prompt);
    } catch (error) {
      if (!isNoAccess(error)) throw error;
      denied.add(wanted);
    }
  }
  response ??= await ask(YAP_FREE_MODEL, system, prompt);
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
