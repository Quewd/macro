import { CONNECTOR_AVAILABILITY_OPTIONS } from '@queries/connectors/availability';
import { useQuery } from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import type { Loadable } from '../context/onboarding-context';
import type { ToolAvailability } from '../primitives/tools';
import { loadableQuery } from './loadable-query';

/** Whether this deployment can connect hosted apps and GitHub at all. */
export function createOnboardingToolAvailability(): Accessor<
  Loadable<ToolAvailability>
> {
  const query = useQuery(() => CONNECTOR_AVAILABILITY_OPTIONS);
  return () =>
    loadableQuery(query, (data) => ({
      apps: data.apps,
      github: data.github,
      directApps: data.directApps ?? [],
    }));
}
