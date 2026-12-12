import { throwOnErr } from '@core/util/result';
import { connectorKeys } from '@queries/connectors/keys';
import { cognitionApiServiceClient } from '@service-cognition/client';
import { useQuery } from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import type { Loadable } from '../context/onboarding-context';
import type { ToolAvailability } from '../primitives/tools';
import { loadableQuery } from './loadable-query';

/** Whether this deployment can connect hosted apps and GitHub at all. */
export function createOnboardingToolAvailability(): Accessor<
  Loadable<ToolAvailability>
> {
  const query = useQuery(() => ({
    queryKey: connectorKeys.availability.queryKey,
    queryFn: () =>
      throwOnErr(() => cognitionApiServiceClient.connectorAvailability()),
    staleTime: 5 * 60 * 1000,
  }));
  return () =>
    loadableQuery(query, (data) => ({
      apps: data.apps,
      github: data.github,
      directApps: data.directApps ?? [],
    }));
}
