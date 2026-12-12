import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { mediaToken, resignMediaUrl } from './quewd-public-data';

// quewd.com's signer (packages/storage/cdn.ts at c722533), for comparison.
function oldSign(subject: string, exp: number, key: string) {
  return createHmac('sha256', key)
    .update(`v1\n${subject}\nguest\n${exp}`)
    .digest('base64url');
}

const CDN = 'https://media.example.com';
const KEY = 'test-signing-key';
const NOW = 1_800_000_000;

describe('resignMediaUrl', () => {
  it('signs a public key exactly as quewd.com did, in the 30-day bucket', () => {
    const key = 'cms/m4k-v1/clip-ab12/loop-v3-720-h264.mp4';
    const stale = `${CDN}/${key}?t=1801440000.guest.old`;
    const exp = Math.ceil((NOW + 2_592_000) / 2_592_000) * 2_592_000;
    expect(resignMediaUrl(stale, KEY, NOW)).toBe(
      `${CDN}/${key}?t=${exp}.guest.${oldSign(key, exp, KEY)}`
    );
  });

  it('keeps a non-public address on 24 hours', () => {
    const stale = `${CDN}/cms/quewd-portfolio-1.mp4?t=1797134400.guest.old`;
    expect(mediaToken(resignMediaUrl(stale, KEY, NOW))?.exp).toBe(NOW + 86_400);
  });

  it('signs a folder grant over the folder', () => {
    const scope = 'cms/m4k-v1/clip-ab12/';
    const stale = `${CDN}/_t/1801440000.guest.old/${scope}hls/master.m3u8`;
    const out = resignMediaUrl(stale, KEY, NOW);
    const exp = mediaToken(out)?.exp ?? 0;
    expect(out).toBe(
      `${CDN}/_t/${exp}.guest.${oldSign(scope, exp, KEY)}/${scope}hls/master.m3u8`
    );
  });

  it('leaves an unsigned address alone', () => {
    expect(resignMediaUrl(`${CDN}/a.png`, KEY, NOW)).toBe(`${CDN}/a.png`);
  });
});
