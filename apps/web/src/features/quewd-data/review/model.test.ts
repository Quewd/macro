import { describe, expect, it } from 'vitest';
import {
  byMoment,
  clientStatus,
  clock,
  desktopReviewLink,
  pickVersion,
  reviewKind,
  shouldOfferDesktop,
  signedOutRedirect,
  signInPath,
  versions,
  wantedVersion,
} from './model';

const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605';

describe('review link model', () => {
  it('keeps the file id in both the app link and the sign-in return', () => {
    expect(desktopReviewLink('cmxabc')).toBe('quewd:///review/cmxabc');
    expect(signInPath('cmxabc', 2)).toBe(
      '/login?redirect=%2Freview%2Fcmxabc%3Fv%3D2'
    );
    expect(desktopReviewLink('cmxabc', 2)).toBe('quewd:///review/cmxabc?v=2');
  });

  it('opens the newest draft unless the link names one', () => {
    const stack = versions([
      [2, 'b'],
      [1, 'a'],
      [3, 'c'],
    ]);
    expect(pickVersion(stack)?.fileId).toBe('c');
    expect(pickVersion(stack, wantedVersion('?v=1'))?.fileId).toBe('a');
    expect(pickVersion(stack, 9)?.fileId).toBe('c');
    expect(pickVersion(versions(undefined))).toBeUndefined();
  });

  it('reads the kind from the stored key, not the signature', () => {
    expect(reviewKind('https://r2.example.com/a/b.mp4?X-Sig=1.png')).toBe(
      'video'
    );
    expect(reviewKind('https://r2.example.com/a/b.JPG?x=1')).toBe('image');
    expect(reviewKind('https://r2.example.com/a/b.zip')).toBe('other');
    expect(reviewKind('https://r2.example.com/a/noext')).toBe('video');
  });

  it('offers the desktop app only to a Mac browser', () => {
    const offer = (inApp: boolean, userAgent: string, touchPoints: number) =>
      shouldOfferDesktop({ inApp, userAgent, touchPoints });
    expect(offer(false, mac, 0)).toBe(true);
    expect(offer(true, mac, 0)).toBe(false);
    // An iPad names itself a Mac.
    expect(offer(false, mac, 5)).toBe(false);
    expect(offer(false, 'iPhone', 5)).toBe(false);
    expect(offer(false, 'Mozilla/5.0 (Linux; Android 14) Chrome/120', 5)).toBe(
      true
    );
    expect(offer(true, 'Mozilla/5.0 (Linux; Android 14)', 5)).toBe(false);
  });
});

describe('comments', () => {
  it('writes a moment as a clock', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(65.9)).toBe('1:05');
    expect(clock(3723)).toBe('1:02:03');
    expect(clock(-4)).toBe('0:00');
  });

  it('orders by moment with general comments last', () => {
    const list = byMoment([
      { atSeconds: null, createdAt: 1 },
      { atSeconds: 30, createdAt: 2 },
      { atSeconds: 5, createdAt: 3 },
      { atSeconds: 30, createdAt: 1 },
    ]);
    expect(list.map((c) => [c.atSeconds, c.createdAt])).toEqual([
      [5, 3],
      [30, 1],
      [30, 2],
      [null, 1],
    ]);
  });
});

describe('signedOutRedirect', () => {
  it('sends a browser that never signed in to sign-in, keeping the draft', () => {
    expect(signedOutRedirect(false, 'file-1', 2)).toBe(signInPath('file-1', 2));
  });

  it('lets a signed-in browser load the review', () => {
    expect(signedOutRedirect(true, 'file-1')).toBeUndefined();
  });
});

describe('clientStatus', () => {
  const d = (
    decision: 'approved' | 'revisions',
    name: string,
    createdAt: number,
    note: string | null = null
  ) => ({ decision, name, note, createdAt });

  it('is nothing until a client decides', () => {
    expect(clientStatus([])).toEqual({ kind: 'open' });
  });

  it('shows the newest revision request', () => {
    expect(
      clientStatus([
        d('revisions', 'Dana', 1, 'a'),
        d('revisions', 'Eve', 2, 'b'),
      ])
    ).toEqual({ kind: 'revisions', by: 'Eve', note: 'b', round: 2 });
  });

  it('approval wins over any request', () => {
    expect(
      clientStatus([
        d('revisions', 'Eve', 3, 'late'),
        d('approved', 'Dana', 2, 'looks great'),
      ])
    ).toEqual({ kind: 'approved', by: 'Dana', note: 'looks great' });
  });
});
