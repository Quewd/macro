import {
  canConnectApp,
  isIntegrationReady,
  type ServerAvailability,
} from '@core/connectors/quewd-apps';
import { throwOnErr } from '@core/util/result';
import { cognitionApiServiceClient } from '@service-cognition/client';
import { useQuery } from '@tanstack/solid-query';
import type { Accessor } from 'solid-js';
import { connectorKeys } from './keys';

/** What this deployment can connect at all, or `undefined` until known. */
export function useConnectorAvailability(): Accessor<
  ServerAvailability | undefined
> {
  const query = useQuery(() => ({
    queryKey: connectorKeys.availability.queryKey,
    queryFn: () =>
      throwOnErr(() => cognitionApiServiceClient.connectorAvailability()),
    staleTime: 5 * 60 * 1000,
  }));
  return () =>
    query.isSuccess
      ? { ...query.data, directApps: query.data.directApps ?? [] }
      : undefined;
}

/**
 * Gates for Connect, by what the server can connect: an integration or app
 * the server cannot connect (or has not said yet) reads as not ready.
 */
export function useIntegrationGate() {
  const availability = useConnectorAvailability();
  return {
    ready: (id: string) => isIntegrationReady(id, undefined, availability()),
    canConnect: (slug: string) =>
      canConnectApp(slug, undefined, availability()),
  };
}
