import { useIsAuthenticated, useUserId } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import {
  useAgreeToAiConsentMutation,
  useAiConsentQuery,
} from '@queries/auth/ai-consent';
import { AI_CONSENT_VERSION } from '../core/ai-consent';
import {
  type AccountConsent,
  type AiConsentGate,
  createAiConsentGate,
} from './create-ai-consent-gate';

/**
 * The AI-consent gate for the signed-in account, for any composer that sends
 * speech or text to a model (iQ, the mic, the Yap wave). Render its notice
 * with `<AiConsentDialog gate={...} />`. Outside a signed-in shell (a fixture,
 * an isolated test) there is no account, so agreement is kept on the device
 * under no id.
 */
export function useAiConsentGate(): AiConsentGate {
  let userId: () => string | undefined = () => undefined;
  let account: AccountConsent | undefined;
  try {
    userId = useUserId();
    const authenticated = useIsAuthenticated();
    const query = useAiConsentQuery();
    const agree = useAgreeToAiConsentMutation();
    account = {
      agreed: () => {
        if (authenticated() !== true) return undefined;
        // An error (offline, server without the record yet) is "unknown":
        // the device copy decides, and the notice is not pushed unasked.
        if (query.isPending || query.isError) return undefined;
        return query.data?.version === AI_CONSENT_VERSION;
      },
      // Only a signed-in account is asked unprompted; signed out, a tap asks.
      settled: () =>
        authenticated() === true && query.isSuccess && !query.isFetching,
      record: (version) => {
        if (authenticated() !== true) return;
        fireAndForget(agree.mutateAsync(version), 'ai-consent');
      },
    };
  } catch {
    // No UserContext or query client above this composer.
  }
  return createAiConsentGate(() => userId() ?? '', account);
}
