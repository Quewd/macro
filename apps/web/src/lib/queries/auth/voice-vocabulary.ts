import { useIsAuthenticated } from '@core/context/user';
import { throwOnErr } from '@core/util/result';
import { queryClient } from '@queries/client';
import { authServiceClient } from '@service-auth/client';
import type { VoiceVocabulary } from '@service-auth/generated/schemas/voiceVocabulary';
import { queryOptions, useMutation, useQuery } from '@tanstack/solid-query';
import { authKeys } from './keys';

function voiceVocabularyQueryOptions(enabled: boolean) {
  return queryOptions({
    queryKey: authKeys.voiceVocabulary.queryKey,
    queryFn: () => throwOnErr(() => authServiceClient.getVoiceVocabulary()),
    enabled,
  });
}

/** The dictation dictionary and snippets saved on the account. */
export function useVoiceVocabularyQuery() {
  const authenticated = useIsAuthenticated();
  return useQuery(() => voiceVocabularyQueryOptions(authenticated() === true));
}

/** Replaces the saved dictionary and snippets. */
export function useSetVoiceVocabularyMutation() {
  return useMutation(() => ({
    mutationFn: (vocabulary: VoiceVocabulary) =>
      throwOnErr(() => authServiceClient.putVoiceVocabulary(vocabulary)),
    onSuccess: (_data, vocabulary) =>
      queryClient.setQueryData<VoiceVocabulary>(
        authKeys.voiceVocabulary.queryKey,
        vocabulary
      ),
  }));
}
