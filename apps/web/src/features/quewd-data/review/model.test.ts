import { describe, expect, it } from 'vitest';
import {
  desktopReviewLink,
  pickVersion,
  reviewKind,
  shouldOfferDesktop,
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
  });
});
