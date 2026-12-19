import { describe, expect, it } from 'vitest';

import { referenceRoleSentence } from './index';

describe("referenceRoleSentence (the one wording of a reference's role)", () => {
  it('identity: one role, then its default exclusions', () => {
    expect(
      referenceRoleSentence({
        tag: '@Image1',
        role: 'identity',
        name: 'the subject',
      })
    ).toBe(
      "@Image1 defines the subject's face, hair and build only. Do not use its background, pose, lighting or framing."
    );
  });

  it('an explicit exclusion list replaces the defaults', () => {
    expect(
      referenceRoleSentence({
        tag: 'The motion video',
        role: 'performance',
        doNotInherit: ['face', 'wardrobe', 'place'],
      })
    ).toBe(
      'The motion video supplies the gestures and delivery only. Do not use its face, wardrobe or background.'
    );
  });

  it('camera motion names the camera job and refuses the subject', () => {
    expect(
      referenceRoleSentence({ tag: '@Video1', role: 'camera_motion' })
    ).toMatch(
      /^@Video1 defines the camera movement, parallax and timing only\./
    );
  });

  it('frame roles are spoken for elsewhere', () => {
    expect(
      referenceRoleSentence({ tag: '@Image1', role: 'first_frame' })
    ).toBeUndefined();
  });
});
