import { useIsAuthenticated } from '@core/context/user';
import { throwOnErr } from '@core/util/result';
import { queryClient } from '@queries/client';
import { authServiceClient } from '@service-auth/client';
import type { AiConsent } from '@service-auth/generated/schemas/aiConsent';
import { queryOptions, useMutation, useQuery } from '@tanstack/solid-query';
import { authKeys } from './keys';

function aiConsentQueryOptions(enabled: boolean) {
  return queryOptions({
    queryKey: authKeys.aiConsent.queryKey,
    queryFn: () => throwOnErr(() => authServiceClient.getAiConsent()),
    enabled,
  });
}

/** Which AI-providers notice version the account agreed to, and when. */
export function useAiConsentQuery() {
  const authenticated = useIsAuthenticated();
  return useQuery(() => aiConsentQueryOptions(authenticated() === true));
}

/** Records that the account agreed to a notice version. */
export function useAgreeToAiConsentMutation() {
  return useMutation(() => ({
    mutationFn: (version: number) =>
      throwOnErr(() => authServiceClient.putAiConsent({ version })),
    onSuccess: (consent) =>
      queryClient.setQueryData<AiConsent>(authKeys.aiConsent.queryKey, consent),
  }));
}
