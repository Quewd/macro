import { WebsocketConnectionState } from '@macro-inc/collaboration/websocket';

export type ConnectionProblem = 'offline' | 'reconnecting';

/** How long a problem lasts before it shows, so a blip or the first connect stays quiet. */
export const CONNECTION_BANNER_DELAY_MS = 3000;

/**
 * What the banner says: the device is offline, or it is online but the live
 * connection to Quewd is down (being retried); nothing when all is well.
 */
export function connectionProblem(
  deviceOffline: boolean,
  socket: WebsocketConnectionState
): ConnectionProblem | undefined {
  if (deviceOffline) return 'offline';
  if (socket === WebsocketConnectionState.Open) return;
  return 'reconnecting';
}

export function connectionBannerText(problem: ConnectionProblem): string {
  return problem === 'offline'
    ? 'You’re offline. Quewd will reconnect when your connection is back.'
    : 'Reconnecting to Quewd…';
}
