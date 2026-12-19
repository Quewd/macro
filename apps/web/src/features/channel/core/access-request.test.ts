import type { ChannelAccessRequest } from '@service-storage/generated/schemas/channelAccessRequest';
import { expect, it } from 'vitest';
import {
  accessDeniedMessages,
  mustJoinFirst,
  requestToJoinView,
} from './access-request';

const request = (
  status: ChannelAccessRequest['status']
): ChannelAccessRequest => ({
  id: 'request-1',
  channel_id: 'channel-1',
  requester_id: 'macro|outsider@example.com',
  status,
  created_at: '2026-10-21T12:00:00Z',
});

it('lets people ask again after an approval from before they left', () => {
  expect(
    requestToJoinView({ can_request: true, request: request('approved') })
  ).toEqual({ kind: 'ask' });
});

it('tells a denied requester when they may ask again', () => {
  expect(
    requestToJoinView({
      can_request: true,
      request: request('denied'),
      retry_after: '2026-10-22T12:00:00Z',
    })
  ).toEqual({ kind: 'denied', retryAfter: '2026-10-22T12:00:00Z' });
  expect(
    requestToJoinView({
      can_request: true,
      request: request('cancelled'),
      retry_after: '2026-10-21T12:01:00Z',
    })
  ).toEqual({ kind: 'wait', retryAfter: '2026-10-21T12:01:00Z' });
});

it('offers nothing in channels that do not take requests', () => {
  expect(
    requestToJoinView({ can_request: false, request: request('pending') })
  ).toBeUndefined();
});

it('lets a teammate join a team channel without asking', () => {
  expect(requestToJoinView({ can_request: true, can_join: true })).toEqual({
    kind: 'join',
  });
  // Joining beats an old request: there is nothing left to wait for.
  expect(
    requestToJoinView({
      can_request: true,
      can_join: true,
      request: request('pending'),
    })
  ).toEqual({ kind: 'join' });
});

it('greets a teammate who may join without saying they have no access', () => {
  const messages = accessDeniedMessages({ kind: 'join' });
  expect(messages?.title).toBe('Join this channel');
  expect(messages?.signedIn('teammate@example.com')).toBe(
    'You’re signed in as teammate@example.com.'
  );
  expect(accessDeniedMessages({ kind: 'ask' })).toBeUndefined();
  expect(accessDeniedMessages(undefined)).toBeUndefined();
});

it('sends a teammate who has not joined a team channel to Join', () => {
  const me = 'macro|teammate@example.com';
  const others = ['macro|owner@example.com'];
  expect(
    mustJoinFirst({ participantIds: others, userId: me, canJoin: true })
  ).toBe(true);
  // Already in it, or not allowed to join outright: the channel itself.
  expect(
    mustJoinFirst({
      participantIds: [...others, me],
      userId: me,
      canJoin: true,
    })
  ).toBe(false);
  expect(
    mustJoinFirst({ participantIds: others, userId: me, canJoin: false })
  ).toBe(false);
  // Nothing decided until the members and the join state have loaded.
  expect(
    mustJoinFirst({ participantIds: undefined, userId: me, canJoin: true })
  ).toBe(false);
  expect(
    mustJoinFirst({ participantIds: others, userId: me, canJoin: undefined })
  ).toBe(false);
});
