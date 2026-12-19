import { describe, expect, it } from 'vitest';

import { baseSheet, example1Sheet, patchSheet } from './fixtures';
import {
  CAMERA_PRESETS,
  CONFLICT_RULES,
  flattenSheet,
  resolve,
} from './resolve';
import type { PromptSheet } from './types';

describe('resolve', () => {
  it('drops empty fields and fields at their Not specified / None / As in the reference / Auto value', () => {
    const sheet = patchSheet(baseSheet(), {
      shot: {
        subject: {
          subj_hair: 'As in the reference',
          subj_outer: 'None',
          subj_desc: '   ',
        },
        action: { act_gestures: ['None'] },
      },
      rig: { camera: { cam_body: 'Not specified', cam_nd: 'None' } },
      post: { style: { st_genre: 'Auto' } },
    });
    const { fields } = resolve(sheet);
    for (const id of [
      'subj_hair',
      'subj_outer',
      'subj_desc',
      'act_gestures',
      'cam_body',
      'cam_nd',
      'st_genre',
    ] as const) {
      expect(fields[id]).toBeUndefined();
    }
    expect(fields.cam_size).toBe('Medium close-up');
  });

  it('keeps real values that happen to equal a UI default', () => {
    expect(resolve(example1Sheet()).fields.act_gestures).toEqual([
      'Open palms',
    ]);
  });

  it('fills the structural defaults: the one subject name and the speaker', () => {
    const bare: PromptSheet = { sheetVersion: '1.0.0', intent: 'create' };
    const r = resolve(bare);
    expect(r.fields.subj_name).toBe('the presenter');
    expect(r.fields.au_speaker).toBe('the presenter');
    expect(r.params).toEqual({
      aspect: '9:16',
      resolution: '1080p',
      durationSeconds: 5,
      bitrate: 'High',
      draft: false,
      soundOn: true,
    });
  });

  it('reads parameters from the sheet', () => {
    const sheet = patchSheet(baseSheet(), {
      post: { timing: { tm_duration: '10' } },
      out: {
        output: {
          out_aspect: '16:9',
          out_res: '720p',
          out_seed: 7,
          out_draft: true,
        },
      },
      shot: { audio: { au_mode: 'Silent' } },
    });
    expect(resolve(sheet).params).toEqual({
      aspect: '16:9',
      resolution: '720p',
      durationSeconds: 10,
      bitrate: 'High',
      seed: 7,
      draft: true,
      soundOn: false,
    });
  });

  it('expands a camera preset into fields the user has not set, and never overwrites a set one', () => {
    const sheet = patchSheet(baseSheet(), {
      rig: {
        camera: {
          cam_preset: 'Slow push-in',
          cam_speed: 'Fast',
          cam_move: undefined,
        },
      },
    });
    const { fields } = resolve(sheet);
    expect(fields.cam_move).toBe('Push-in (dolly in)');
    expect(fields.cam_speed).toBe('Fast');
    expect(fields.cam_ease).toBe('Eases out (settles at the end)');
    expect(Object.keys(CAMERA_PRESETS)).toHaveLength(10);
  });

  it('drops fields a reference already supplies (one element, one source)', () => {
    const sheet = patchSheet(example1Sheet(), {
      shot: { subject: { subj_hair: 'Short and curly', subj_age: 'Thirties' } },
    });
    const { fields } = resolve(sheet);
    expect(fields.subj_hair).toBeUndefined();
    expect(fields.subj_age).toBeUndefined();
    expect(fields.subj_top).toBe('White crew-neck tee');
    const withScene = patchSheet(baseSheet(), {
      references: [
        {
          id: 'Image1',
          kind: 'image',
          role: 'scene',
          doNotInherit: ['people'],
        },
      ],
    });
    expect(resolve(withScene).fields.env_type).toBeUndefined();
  });

  it('drops fields the tool cannot take (matrix)', () => {
    const sheet = patchSheet(baseSheet(), {
      tool: 'image',
      shot: { audio: { au_dialogue: 'Hello there.' } },
    });
    expect(resolve(sheet).fields.au_dialogue).toBeUndefined();
  });

  it('flattens by field id regardless of key order', () => {
    const flat = flattenSheet(example1Sheet());
    expect(flat.cam_size).toBe('Medium close-up');
    expect(flat.lt_time).toBe('Morning');
  });
});

describe('conflict rules (kept from the Cinema stills composer)', () => {
  const cases: Array<[string, Record<string, unknown>, string]> = [
    [
      'silhouette-high-key-grade',
      {
        rig: { light: { lt_style: 'Silhouette' } },
        post: { post_colour: { col_lut: 'High-key clean' } },
      },
      'col_lut',
    ],
    [
      'low-key-high-key-grade',
      {
        rig: { light: { lt_style: 'Low-key (dark, dramatic)' } },
        post: { post_colour: { col_lut: 'High-key clean' } },
      },
      'col_lut',
    ],
    [
      'high-key-night-grade',
      {
        rig: { light: { lt_style: 'High-key (bright, few shadows)' } },
        post: { post_colour: { col_lut: 'Neon night' } },
      },
      'col_lut',
    ],
    [
      'macro-wide-focal',
      { rig: { camera: { cam_lens: 'Macro lens', cam_focal: '24 mm wide' } } },
      'cam_focal',
    ],
    [
      'tilt-shift-f11',
      {
        rig: {
          camera: { cam_lens: 'Tilt-shift', cam_aperture: 'f/11 (deep focus)' },
        },
      },
      'cam_aperture',
    ],
    [
      'f11-telephoto',
      {
        rig: {
          camera: {
            cam_aperture: 'f/11 (deep focus)',
            cam_focal: '135 mm telephoto',
          },
        },
      },
      'cam_aperture',
    ],
    [
      'macro-f16',
      {
        rig: {
          camera: {
            cam_lens: 'Macro lens',
            cam_aperture: 'f/16+ (everything sharp)',
          },
        },
      },
      'cam_aperture',
    ],
    [
      'fov-over-focal',
      {
        rig: { camera: { cam_fov: '63 degrees', cam_focal: '50 mm standard' } },
      },
      'cam_focal',
    ],
    [
      '16mm-black-and-white',
      {
        rig: {
          camera: {
            cam_body: '16mm film camera (visible grain, soft, textured)',
          },
        },
        post: { post_colour: { col_lut: 'Black and white' } },
      },
      'cam_body',
    ],
  ];

  it('has the nine rules', () => {
    expect(CONFLICT_RULES.map((r) => r.id)).toEqual(cases.map((c) => c[0]));
  });

  for (const [id, patch, dropped] of cases) {
    it(`${id}: drops ${dropped} and says so`, () => {
      const r = resolve(patchSheet(baseSheet(), patch));
      expect(r.fields[dropped as keyof typeof r.fields]).toBeUndefined();
      expect(r.notes.some((n) => n.id === id)).toBe(true);
    });
  }

  it('keeps both cues when they do not conflict', () => {
    const r = resolve(
      patchSheet(baseSheet(), {
        rig: { light: { lt_style: 'Silhouette' } },
        post: { post_colour: { col_lut: 'Teal and orange' } },
      })
    );
    expect(r.fields.col_lut).toBe('Teal and orange');
    expect(r.notes).toHaveLength(0);
  });
});
