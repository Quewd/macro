import { WebsocketConnectionState } from '@macro-inc/collaboration/websocket';
import { describe, expect, it } from 'vitest';
import { connectionBannerText, connectionProblem } from './connection-banner';

describe('connectionProblem', () => {
  it('is quiet while connected', () => {
    expect(
      connectionProblem(false, WebsocketConnectionState.Open)
    ).toBeUndefined();
  });

  it('says offline when the device is offline, whatever the socket says', () => {
    for (const socket of [
      WebsocketConnectionState.Open,
      WebsocketConnectionState.Reconnecting,
      WebsocketConnectionState.Closed,
    ]) {
      expect(connectionProblem(true, socket)).toBe('offline');
    }
  });

  it('says reconnecting when online but the live connection is down', () => {
    for (const socket of [
      WebsocketConnectionState.Connecting,
      WebsocketConnectionState.Reconnecting,
      WebsocketConnectionState.Closing,
      WebsocketConnectionState.Closed,
    ]) {
      expect(connectionProblem(false, socket)).toBe('reconnecting');
    }
  });

  it('names Quewd, not the old product', () => {
    expect(connectionBannerText('offline')).toContain('Quewd');
    expect(connectionBannerText('reconnecting')).toContain('Quewd');
  });
});
