import { useUserId } from '@core/context/user';
import {
  type AiConsentGate,
  createAiConsentGate,
} from './create-ai-consent-gate';

/**
 * The AI-consent gate for the signed-in account, for any composer that sends
 * speech or text to a model (the mic, the Yap wave). Render its notice with
 * `<AiConsentDialog gate={...} />`. Outside a signed-in shell (a fixture, an
 * isolated test) there is no account, so agreement is kept under no id.
 */
export function useAiConsentGate(): AiConsentGate {
  let userId: () => string | undefined = () => undefined;
  try {
    userId = useUserId();
  } catch {
    // No UserContext above this composer.
  }
  return createAiConsentGate(() => userId() ?? '');
}
