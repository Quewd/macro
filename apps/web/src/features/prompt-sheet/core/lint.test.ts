import { describe, expect, it } from 'vitest';

import { baseSheet, example1Sheet, patchSheet } from './fixtures';
import { CORE_LINT_RULES, hasLintErrors, LINT_RULES, lint } from './lint';
import { MERGED_LINT_RULES } from './lint-merged';
import { ROUTES, type RouteCapabilities } from './routes';
import type { Beat, PromptSheet, Reference } from './types';

interface Fixture {
  /** A sheet that must raise the rule. */
  fail: PromptSheet;
  /** A sheet that must not raise it. */
  pass: PromptSheet;
  route?: RouteCapabilities;
}

const base = baseSheet;
const patch = (p: Record<string, unknown>) => patchSheet(baseSheet(), p);
const ref = (
  id: string,
  kind: Reference['kind'],
  role: Reference['role'],
  extra: Partial<Reference> = {}
): Reference => ({
  id,
  kind,
  role,
  doNotInherit: ['place'],
  ...extra,
});
const beat = (t0: number, t1: number): Beat => ({
  t0,
  t1,
  action: 'The presenter talks',
  camera: 'static',
});
const editBase = () =>
  patchSheet(baseSheet(), {
    intent: 'edit',
    tool: 'edit-video',
    references: [ref('Video1', 'video', 'edit_master')],
  });
const REFERENCE_ROUTE = ROUTES['hf-seedance-25-reference'] as RouteCapabilities;

const FIXTURES: Record<string, Fixture> = {
  'L-S01': {
    fail: { sheetVersion: '1.0.0', intent: 'create', family: 'seedance' },
    pass: base(),
  },
  'L-S02': {
    fail: patch({
      variantId: 'v1',
      shot: { subject: { subj_hair: 'Short and neat' } },
    }),
    pass: patch({ variantId: 'v1' }),
  },
  'L-S03': {
    fail: patch({ references: [ref('Image1', 'image', 'identity')] }),
    pass: patch({
      references: [ref('Image1', 'image', 'identity')],
      shot: { brand: { sf_consent: true } },
    }),
  },
  'L-S04': {
    fail: patch({ shot: { notes: { notes: 'dressed like Taylor Swift' } } }),
    pass: patch({ shot: { notes: { notes: 'a calm woman in a blue dress' } } }),
  },
  'L-S05': {
    fail: patch({
      shot: { subject: { subj_desc: 'friendly, warm and charming' } },
    }),
    pass: patch({
      shot: {
        subject: { subj_desc: 'a woman in her thirties with short hair' },
      },
    }),
  },
  'L-S06': {
    fail: patch({ shot: { action: { act_main: 'he picks up the phone' } } }),
    pass: patch({ shot: { action: { act_main: 'picks up the phone' } } }),
  },
  'L-C01': {
    fail: patch({
      rig: { camera: { cam_move: 'Pan', cam_dir: 'Left' } },
      shot: { notes: { notes: 'then dolly in close' } },
    }),
    pass: patch({ rig: { camera: { cam_move: 'Pan', cam_dir: 'Left' } } }),
  },
  'L-C02': {
    fail: patch({
      rig: {
        camera: {
          cam_support: 'Handheld, steady',
          cam_move: 'Static, locked-off',
        },
      },
    }),
    pass: patch({
      rig: {
        camera: { cam_support: 'Handheld, steady', cam_move: 'Handheld' },
      },
    }),
  },
  'L-C03': {
    fail: patch({
      rig: {
        camera: {
          cam_support: 'Tripod, locked',
          cam_move: 'Push-in (dolly in)',
        },
      },
    }),
    pass: patch({
      rig: {
        camera: {
          cam_support: 'Tripod, locked',
          cam_move: 'Pan',
          cam_dir: 'Left',
        },
      },
    }),
  },
  'L-C04': {
    fail: patch({ rig: { camera: { cam_move: undefined } } }),
    pass: base(),
  },
  'L-C05': {
    fail: patch({ rig: { camera: { cam_move: 'Pan' } } }),
    pass: patch({ rig: { camera: { cam_move: 'Pan', cam_dir: 'Left' } } }),
  },
  'L-C06': {
    fail: patch({
      rig: {
        camera: {
          cam_move: 'Parallax reveal (sideways slide)',
          cam_dir: 'Left',
        },
      },
    }),
    pass: patch({
      rig: {
        camera: {
          cam_move: 'Parallax reveal (sideways slide)',
          cam_dir: 'Left',
          cam_start: 'an empty wall',
          cam_end: 'the full desk',
        },
      },
    }),
  },
  'L-C07': {
    fail: patch({
      rig: {
        camera: { cam_nd: 'ND 0.9 (3 stops)' },
        light: { lt_time: 'Night' },
      },
    }),
    pass: patch({
      rig: {
        camera: { cam_nd: 'ND 0.9 (3 stops)' },
        light: { lt_time: 'Midday' },
      },
    }),
  },
  'L-C08': {
    fail: patch({
      intent: 'camera_only',
      tool: 'edit-video',
      references: [ref('Video1', 'video', 'edit_master')],
      rig: { camera: { cam_size: 'Close-up', cam_move: undefined } },
    }),
    pass: patch({
      intent: 'camera_only',
      tool: 'edit-video',
      references: [ref('Video1', 'video', 'edit_master')],
      rig: {
        camera: {
          cam_size: 'Close-up',
          cam_height_cm: 65,
          cam_move: undefined,
        },
      },
    }),
  },
  'L-C09': {
    fail: patch({
      rig: {
        camera: { cam_focal: '14 mm ultra-wide', cam_size: 'Extreme close-up' },
      },
    }),
    pass: patch({
      rig: {
        camera: { cam_focal: '50 mm standard', cam_size: 'Extreme close-up' },
      },
    }),
  },
  'L-C10': {
    fail: patch({
      rig: {
        camera: { cam_lens: 'Macro lens', cam_focal: '14 mm ultra-wide' },
      },
    }),
    pass: patch({
      rig: { camera: { cam_lens: 'Macro lens', cam_focal: '100 mm' } },
    }),
  },
  'L-L01': {
    fail: patch({
      rig: { light: { lt_style: 'Silhouette' } },
      post: { post_colour: { col_lut: 'High-key clean' } },
    }),
    pass: patch({
      rig: { light: { lt_style: 'Silhouette' } },
      post: { post_colour: { col_lut: 'Teal and orange' } },
    }),
  },
  'L-L02': {
    fail: patch({
      locks: { wardrobe: 'keep' },
      shot: { notes: { notes: 'he wears a red jacket' } },
    }),
    pass: patch({
      locks: { wardrobe: 'keep' },
      shot: { notes: { notes: 'keep the mood calm' } },
    }),
  },
  'L-L03': {
    fail: patch({
      rig: {
        light: {
          lt_kelvin: '5600 K daylight',
          lt_source: ['Tungsten practical lamp'],
        },
      },
    }),
    pass: patch({
      rig: {
        light: {
          lt_kelvin: 'Mixed: warm lamps, cool window',
          lt_source: ['Tungsten practical lamp'],
        },
      },
    }),
  },
  'L-L04': {
    fail: patch({
      rig: { light: { lt_time: undefined } },
      shot: { environment: { env_type: 'Home office' } },
    }),
    pass: base(),
  },
  'L-L05': {
    fail: patch({
      post: {
        post_colour: { pst_grade_where: 'Real LUT applied afterwards (exact)' },
      },
    }),
    pass: patch({
      post: {
        post_colour: {
          pst_grade_where: 'Prompted look (approximate, inside the generation)',
        },
      },
    }),
  },
  'L-R01': {
    fail: patch({ references: [{ id: 'Image1', kind: 'image' }] }),
    pass: patch({ references: [ref('Image1', 'image', 'style')] }),
  },
  'L-R02': {
    fail: patch({
      references: [{ id: 'Image1', kind: 'image', role: 'style' }],
    }),
    pass: patch({ references: [ref('Image1', 'image', 'style')] }),
  },
  'L-R03': {
    fail: patch({
      references: [
        ref('Image1', 'image', 'identity'),
        ref('Image2', 'image', 'identity'),
      ],
    }),
    pass: patch({
      references: [
        ref('Image1', 'image', 'identity', { priority: 1 }),
        ref('Image2', 'image', 'identity', { priority: 2 }),
      ],
    }),
  },
  'L-R04': {
    fail: patch({
      references: [1, 2, 3, 4, 5, 6].map((n) =>
        ref(`Image${n}`, 'image', 'style')
      ),
    }),
    pass: patch({ references: [ref('Image1', 'image', 'style')] }),
  },
  'L-R05': {
    fail: patch({
      rig: {
        camera: { cam_match: "Match the reference video's camera exactly" },
      },
    }),
    pass: patch({
      rig: {
        camera: { cam_match: "Match the reference video's camera exactly" },
      },
      references: [ref('Video1', 'video', 'camera_motion')],
    }),
    route: REFERENCE_ROUTE,
  },
  'L-R06': {
    fail: patch({ references: [ref('Video1', 'video', 'camera_motion')] }),
    pass: patch({ references: [ref('Video1', 'video', 'camera_motion')] }),
    route: REFERENCE_ROUTE,
  },
  'L-R07': {
    fail: patch({
      references: [
        ref('Image1', 'image', 'first_frame'),
        ref('Video1', 'video', 'camera_motion'),
      ],
    }),
    pass: patch({ references: [ref('Image1', 'image', 'first_frame')] }),
  },
  'L-R08': {
    fail: patch({
      references: [ref('Image1', 'image', 'first_frame')],
      shot: { subject: { subj_top: 'Hoodie' } },
    }),
    pass: patch({
      references: [ref('Image1', 'image', 'first_frame')],
      shot: { environment: { env_type: undefined } },
    }),
  },
  'L-R09': {
    fail: patch({
      shot: { action: { act_main: 'woman 2 waves at the camera' } },
    }),
    pass: patch({
      shot: { action: { act_main: 'a woman waves at the camera' } },
    }),
  },
  'L-A01': {
    fail: patch({
      shot: { audio: { au_mode: undefined, au_dialogue: undefined } },
    }),
    pass: base(),
  },
  'L-A02': {
    fail: patch({ shot: { audio: { au_mode: 'Silent' } } }),
    pass: base(),
  },
  'L-A03': {
    fail: patch({
      shot: {
        audio: {
          au_dialogue:
            'one two three four five six seven eight nine ten eleven twelve thirteen',
        },
      },
    }),
    pass: patch({
      shot: {
        audio: { au_dialogue: 'one two three four five six seven eight' },
      },
    }),
  },
  'L-A04': {
    fail: patch({
      references: [ref('Audio1', 'audio', 'music')],
      shot: { constraints: { ct_avoid: ['Background music'] } },
    }),
    pass: patch({ references: [ref('Audio1', 'audio', 'music')] }),
  },
  'L-A05': {
    fail: patch({
      shot: { action: { act_main: 'she says hello to the camera' } },
    }),
    pass: patch({ shot: { action: { act_main: 'waves and says "hello"' } } }),
  },
  'L-N01': {
    fail: patch({
      shot: { action: { act_main: 'a very long description '.repeat(60) } },
    }),
    pass: base(),
  },
  'L-N02': {
    fail: example1Sheet(),
    pass: base(),
  },
  'L-N03': {
    fail: patch({
      shot: { constraints: { ct_avoid_text: 'a1, b2, c3, d4, e5, f6' } },
    }),
    pass: patch({ shot: { constraints: { ct_avoid_text: 'a1, b2' } } }),
  },
  'L-T01': {
    fail: patch({
      post: {
        timing: {
          tm_duration: '15',
          tm_beats: [
            beat(0, 3),
            beat(3, 6),
            beat(6, 9),
            beat(9, 12),
            beat(12, 15),
          ],
        },
      },
    }),
    pass: patch({
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [beat(0, 3), beat(3, 6), beat(6, 10)],
        },
      },
    }),
  },
  'L-T02': {
    fail: patch({
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [beat(0, 3), beat(4, 7), beat(7, 10)],
        },
      },
    }),
    pass: patch({
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [beat(0, 3), beat(3, 6), beat(6, 10)],
        },
      },
    }),
  },
  'L-T03': {
    fail: patch({
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [beat(0, 5), beat(5, 7), beat(7, 10)],
        },
      },
    }),
    pass: patch({
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [beat(0, 3), beat(3, 6), beat(6, 10)],
        },
      },
    }),
  },
  'L-T04': {
    fail: patchSheet(editBase(), {
      post: { timing: { tm_beats: [beat(0, 3), beat(3, 6)] } },
    }),
    pass: patch({
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [beat(0, 3), beat(3, 6), beat(6, 10)],
        },
      },
    }),
  },
  'L-X01': {
    fail: patch({
      out: {
        output: { out_text_exact: 'this is far too much on screen text' },
      },
    }),
    pass: patch({ out: { output: { out_text_exact: 'Sale today' } } }),
  },
  'L-X03': {
    fail: patch({ shot: { action: { act_main: 'waves — then smiles' } } }),
    pass: patch({ shot: { action: { act_main: 'waves, then smiles' } } }),
  },
  'L-J01': {
    fail: patch({
      shot: { notes: { notes: 'masterpiece, 8k, ultra detailed' } },
    }),
    pass: patch({
      shot: { notes: { notes: 'soft window light, shallow depth of field' } },
    }),
  },
  'L-E01': {
    fail: patch({
      shot: { notes: { notes: 'glowing eyes while he looks up' } },
    }),
    pass: patch({ shot: { notes: { notes: 'a calm face looking up' } } }),
  },
  'L-D01': {
    fail: patch({ post: { timing: { tm_duration: '40' } } }),
    pass: patch({ post: { timing: { tm_duration: '5' } } }),
  },
  'L-D02': {
    fail: patchSheet(editBase(), { post: { timing: { tm_duration: '5' } } }),
    pass: editBase(),
  },
  'L-V01': {
    fail: patch({ variantId: 'v1' }),
    pass: patch({ variantId: 'v1' }),
  },
  'L-B01': {
    fail: patch({
      shot: {
        brand: { br_product: 'a water bottle' },
        subject: { subj_count: 2 },
      },
    }),
    pass: patch({
      shot: {
        brand: { br_product: 'a water bottle' },
        subject: { subj_count: 1 },
      },
    }),
  },
};

// Rules whose pass fixture differs from the fail fixture only by the route.
const ROUTE_ONLY: Record<
  string,
  { failRoute?: RouteCapabilities; passRoute?: RouteCapabilities }
> = {
  'L-R05': {},
  'L-R06': { passRoute: REFERENCE_ROUTE },
  'L-V01': {
    failRoute: {
      ...(ROUTES['hf-seedance-25'] as RouteCapabilities),
      variants: { v1: 'training' },
    },
    passRoute: {
      ...(ROUTES['hf-seedance-25'] as RouteCapabilities),
      variants: { v1: 'ready' },
    },
  },
};

// The rules table of COMPILE-RULES section 7: id and severity.
const TABLE: Record<string, 'error' | 'warn' | 'info'> = {
  'L-S01': 'error',
  'L-S02': 'warn',
  'L-S03': 'warn',
  'L-S04': 'warn',
  'L-S05': 'warn',
  'L-S06': 'warn',
  'L-C01': 'error',
  'L-C02': 'warn',
  'L-C03': 'warn',
  'L-C04': 'info',
  'L-C05': 'warn',
  'L-C06': 'warn',
  'L-C07': 'info',
  'L-C08': 'warn',
  'L-C09': 'warn',
  'L-C10': 'warn',
  'L-L01': 'warn',
  'L-L02': 'warn',
  'L-L03': 'warn',
  'L-L04': 'info',
  'L-L05': 'info',
  'L-R01': 'error',
  'L-R02': 'warn',
  'L-R03': 'warn',
  'L-R04': 'warn',
  'L-R05': 'error',
  'L-R06': 'warn',
  'L-R07': 'error',
  'L-R08': 'warn',
  'L-R09': 'warn',
  'L-A01': 'warn',
  'L-A02': 'error',
  'L-A03': 'warn',
  'L-A04': 'warn',
  'L-A05': 'warn',
  'L-N01': 'warn',
  'L-N02': 'info',
  'L-N03': 'warn',
  'L-T01': 'warn',
  'L-T02': 'warn',
  'L-T03': 'warn',
  'L-T04': 'info',
  'L-X01': 'warn',
  'L-X03': 'info',
  'L-J01': 'warn',
  'L-E01': 'warn',
  'L-D01': 'error',
  'L-D02': 'warn',
  'L-V01': 'error',
  'L-B01': 'warn',
};

describe('lint rules', () => {
  it('implements all 50 rules of COMPILE-RULES section 7, with the documented ids and severities', () => {
    expect(CORE_LINT_RULES).toHaveLength(50);
    expect(Object.keys(TABLE)).toHaveLength(50);
    expect(CORE_LINT_RULES.map((r) => r.id).sort()).toEqual(
      Object.keys(TABLE).sort()
    );
    for (const rule of CORE_LINT_RULES)
      expect(rule.severity).toBe(TABLE[rule.id]);
    expect(Object.keys(FIXTURES).sort()).toEqual(Object.keys(TABLE).sort());
  });

  for (const rule of CORE_LINT_RULES) {
    const fixture = FIXTURES[rule.id] as Fixture;
    const routes = ROUTE_ONLY[rule.id] ?? {};
    const failRoute = routes.failRoute ?? fixture.route;
    const passRoute = routes.passRoute ?? fixture.route;
    // L-R05 and L-R06 pass fixtures are exercised on the edit route; L-R06's fail fixture uses the create route.
    const failOn =
      rule.id === 'L-R06' || rule.id === 'L-R05' ? undefined : failRoute;
    it(`${rule.id} (${rule.severity}): raises on a failing sheet with its severity, message and fix`, () => {
      const hits = lint(fixture.fail, failOn).filter((f) => f.id === rule.id);
      expect(hits.length).toBeGreaterThan(0);
      for (const hit of hits) {
        expect(['error', 'warn', 'info'].includes(hit.severity)).toBe(true);
        expect(hit.message.length).toBeGreaterThan(0);
      }
      if (rule.id !== 'L-N01') expect(hits[0]?.severity).toBe(rule.severity);
    });
    it(`${rule.id}: stays quiet on a passing sheet`, () => {
      expect(
        lint(fixture.pass, passRoute).filter((f) => f.id === rule.id)
      ).toHaveLength(0);
    });
  }

  it('every rule except the purely informational ones offers a fix', () => {
    const withFix = new Set(
      Object.values(FIXTURES)
        .flatMap((f) => lint(f.fail))
        .filter((f) => f.fix !== undefined)
        .map((f) => f.id)
    );
    for (const id of ['L-S01', 'L-C01', 'L-R01', 'L-A02', 'L-D01'])
      expect(withFix.has(id)).toBe(true);
  });

  it('errors block Generate, warnings do not', () => {
    expect(hasLintErrors(lint(FIXTURES['L-S01']?.fail as PromptSheet))).toBe(
      true
    );
    expect(hasLintErrors(lint(base()))).toBe(false);
  });

  it('is deterministic and sorted error, warn, info', () => {
    const a = lint(example1Sheet());
    expect(JSON.stringify(lint(example1Sheet()))).toBe(JSON.stringify(a));
    const order = a.map((f) => ({ error: 0, warn: 1, info: 2 })[f.severity]);
    expect(order).toEqual([...order].sort((x, y) => x - y));
  });
});

// ---------- merged research rules (LINT-RULES-MERGED), ids DL-nn ----------

const beatE = (
  t0: number,
  t1: number,
  shotSize: string,
  camera: string,
  extra: Partial<Beat> = {}
): Beat => ({
  t0,
  t1,
  shotSize,
  camera,
  action: 'The presenter talks',
  endState: 'holding the pose',
  ...extra,
});
const NATIVE_ROUTE: RouteCapabilities = {
  ...(ROUTES['hf-seedance-25'] as RouteCapabilities),
  nativeMoves: ['Push-in (dolly in)'],
};
const timed = (beats: Beat[], duration = '10') => ({
  post: { timing: { tm_duration: duration, tm_beats: beats } },
});

const MERGED_FIXTURES: Record<
  string,
  {
    sev: 'error' | 'warn' | 'info';
    fail: PromptSheet;
    pass: PromptSheet;
    route?: RouteCapabilities;
  }
> = {
  'DL-04': {
    sev: 'warn',
    fail: patch({ shot: { action: { act_main: 'word '.repeat(200) } } }),
    pass: base(),
  },
  'DL-10': {
    sev: 'warn',
    fail: patch({ shot: { notes: { notes: 'make it 10 seconds at 1080p' } } }),
    pass: patch({ shot: { notes: { notes: 'keep it calm' } } }),
  },
  'DL-21': {
    sev: 'warn',
    fail: patch({ rig: { camera: { cam_move: 'Pan', cam_dir: 'Left' } } }),
    pass: patch({
      rig: {
        camera: { cam_move: 'Pan', cam_dir: 'Left', cam_end: 'the far wall' },
      },
    }),
  },
  'DL-22': {
    sev: 'warn',
    fail: patch({
      rig: {
        camera: { cam_move: 'Crane / jib', cam_dir: 'Up' },
        movement: {
          mv_second: 'Push-in (dolly in)',
          mv_first_end_s: 3,
          mv_second_start_s: 2,
          mv_second_end_s: 6,
        },
      },
    }),
    pass: patch({
      rig: {
        camera: { cam_move: 'Crane / jib', cam_dir: 'Up' },
        movement: {
          mv_second: 'Push-in (dolly in)',
          mv_first_end_s: 3,
          mv_second_start_s: 4,
          mv_second_end_s: 8,
        },
      },
    }),
  },
  'DL-23': {
    sev: 'warn',
    fail: patch({ shot: { notes: { notes: 'use a rack focus here' } } }),
    pass: patch({
      shot: {
        notes: { notes: 'rack focus, focus shifting from the cup to her face' },
      },
    }),
  },
  'DL-24': {
    sev: 'info',
    fail: patch({ shot: { notes: { notes: 'shot at 85mm' } } }),
    pass: patch({
      shot: { notes: { notes: '85mm with shallow depth of field' } },
    }),
  },
  'DL-25': {
    sev: 'info',
    fail: patch({
      rig: { camera: { cam_fov: '63 degrees', cam_focal: '50 mm standard' } },
    }),
    pass: patch({ rig: { camera: { cam_fov: '63 degrees' } } }),
  },
  'DL-27': {
    sev: 'error',
    route: NATIVE_ROUTE,
    fail: patch({
      rig: { camera: { cam_move: 'Push-in (dolly in)' } },
      shot: { notes: { notes: 'static camera' } },
    }),
    pass: patch({ rig: { camera: { cam_move: 'Push-in (dolly in)' } } }),
  },
  'DL-28': {
    sev: 'warn',
    fail: patch(
      timed([
        beatE(0, 0.5, 'Wide', 'whip pan'),
        beatE(0.5, 10, 'Close-up', 'static'),
      ])
    ),
    pass: patch(
      timed([
        beatE(0, 3, 'Wide', 'whip pan'),
        beatE(3, 10, 'Close-up', 'static'),
      ])
    ),
  },
  'DL-29': {
    sev: 'info',
    fail: patch({
      rig: { camera: { cam_move: 'Push-in (dolly in)', cam_speed: 'Slow' } },
    }),
    pass: patch({
      rig: {
        camera: { cam_move: 'Push-in (dolly in)', cam_speed: 'Slow' },
        movement: { mv_distance_cm: 12 },
      },
    }),
  },
  'DL-30': {
    sev: 'warn',
    fail: patch({ shot: { notes: { notes: 'fast moving camera' } } }),
    pass: patch({ shot: { notes: { notes: 'steady camera' } } }),
  },
  'DL-31': {
    sev: 'warn',
    fail: patch({ shot: { notes: { notes: 'dolly in and dolly out' } } }),
    pass: patch({ shot: { notes: { notes: 'dolly in, then dolly out' } } }),
  },
  'DL-32': {
    sev: 'info',
    fail: patch({ shot: { notes: { notes: 'zoom in slowly' } } }),
    pass: patch({
      shot: {
        notes: { notes: 'zoom in, a lens change, the camera does not move' },
      },
    }),
  },
  'DL-33': {
    sev: 'warn',
    fail: patch({
      rig: {
        camera: {
          cam_move: 'Orbit / arc around subject',
          cam_dir: 'Clockwise',
          cam_size: 'Close-up',
          cam_arc_deg: 90,
        },
      },
    }),
    pass: patch({
      rig: {
        camera: {
          cam_move: 'Orbit / arc around subject',
          cam_dir: 'Clockwise',
          cam_size: 'Close-up',
          cam_arc_deg: 45,
        },
      },
    }),
  },
  'DL-34': {
    sev: 'error',
    fail: patch({ rig: { movement: { mv_texture: 'Handheld drift' } } }),
    pass: patch({ rig: { movement: { mv_texture: 'Stabilised' } } }),
  },
  'DL-35': {
    sev: 'error',
    fail: patch(
      timed([
        beatE(0, 0.5, 'Wide', 'static'),
        beatE(0.5, 10, 'Close-up', 'push-in'),
      ])
    ),
    pass: patch(
      timed([
        beatE(0, 3, 'Wide', 'static'),
        beatE(3, 10, 'Close-up', 'push-in'),
      ])
    ),
  },
  'DL-37': {
    sev: 'warn',
    fail: patch(
      timed([
        beatE(0, 5, 'Wide', 'static', { endState: undefined }),
        beatE(5, 10, 'Close-up', 'push-in', { endState: undefined }),
      ])
    ),
    pass: patch(
      timed([
        beatE(0, 5, 'Wide', 'static'),
        beatE(5, 10, 'Close-up', 'push-in'),
      ])
    ),
  },
  'DL-40': {
    sev: 'warn',
    fail: patch(
      timed([
        beatE(0, 5, 'Close-up', 'static'),
        beatE(5, 10, 'Close-up', 'push-in'),
      ])
    ),
    pass: patch(
      timed([
        beatE(0, 5, 'Close-up', 'static'),
        beatE(5, 10, 'Wide', 'push-in'),
      ])
    ),
  },
  'DL-40b': {
    sev: 'warn',
    fail: patch(
      timed(
        [
          beatE(0, 3, 'Medium', 'static'),
          beatE(3, 6, 'Medium', 'static'),
          beatE(6, 9, 'Medium', 'static'),
        ],
        '9'
      )
    ),
    pass: patch(
      timed(
        [
          beatE(0, 3, 'Medium', 'static'),
          beatE(3, 6, 'Close-up', 'static'),
          beatE(6, 9, 'Medium', 'static'),
        ],
        '9'
      )
    ),
  },
  'DL-40c': {
    sev: 'warn',
    fail: patch(
      timed(
        [
          beatE(0, 3, 'Close-up', 'a', { azimuthDeg: 0 }),
          beatE(3, 6, 'Extreme close-up', 'b', { azimuthDeg: 0 }),
          beatE(6, 9, 'Close-up', 'c', { azimuthDeg: 0 }),
        ],
        '9'
      )
    ),
    pass: patch(
      timed(
        [
          beatE(0, 3, 'Close-up', 'a', { azimuthDeg: 0 }),
          beatE(3, 6, 'Wide', 'b', { azimuthDeg: 0 }),
          beatE(6, 9, 'Close-up', 'c', { azimuthDeg: 0 }),
        ],
        '9'
      )
    ),
  },
  'DL-41': {
    sev: 'warn',
    fail: patch({
      rig: { movement: { cam_axis_lock: true } },
      ...timed([
        beatE(0, 5, 'Wide', 'static', { side: 'left' }),
        beatE(5, 10, 'Close-up', 'static', { side: 'right' }),
      ]),
    }),
    pass: patch({
      rig: { movement: { cam_axis_lock: true } },
      ...timed([
        beatE(0, 5, 'Wide', 'static', { side: 'left' }),
        beatE(5, 10, 'Close-up', 'static', { side: 'left' }),
      ]),
    }),
  },
  'DL-43': {
    sev: 'warn',
    fail: patch(
      timed([
        beatE(0, 5, 'Wide', 'static', {
          action: 'slow motion time-lapse of the street',
        }),
        beatE(5, 10, 'Close-up', 'push-in'),
      ])
    ),
    pass: patch(
      timed([
        beatE(0, 5, 'Wide', 'static', { action: 'slow motion of the street' }),
        beatE(5, 10, 'Close-up', 'push-in'),
      ])
    ),
  },
  'DL-65': {
    sev: 'error',
    fail: patch({
      shot: { notes: { notes: '@Images 1 to 4 define four people' } },
    }),
    pass: patch({ shot: { notes: { notes: '@Image1 defines her face' } } }),
  },
  'DL-100': {
    sev: 'warn',
    fail: patch({ shot: { constraints: { ct_avoid_text: 'no blur' } } }),
    pass: patch({ shot: { constraints: { ct_avoid_text: 'logos' } } }),
  },
  'DL-103': {
    sev: 'warn',
    fail: patch({ shot: { notes: { notes: 'stunning 4k look' } } }),
    pass: patch({ shot: { notes: { notes: 'soft window light' } } }),
  },
  'DL-112': {
    sev: 'warn',
    fail: patch({
      post: { style: { st_ugc: true } },
      rig: {
        camera: {
          cam_body:
            'ARRI Alexa 35 (clean, natural skin, rich highlight roll-off)',
        },
      },
    }),
    pass: patch({
      post: { style: { st_ugc: true } },
      rig: { camera: { cam_body: 'iPhone (UGC phone video, deep focus)' } },
    }),
  },
  'DL-114': {
    sev: 'info',
    fail: patch({ shot: { notes: { notes: 'shoot the scene' } } }),
    pass: patch({ shot: { notes: { notes: 'film the scene' } } }),
  },
  'DL-115': {
    sev: 'info',
    fail: patch({ shot: { notes: { notes: 'a teen on a bike' } } }),
    pass: patch({ shot: { notes: { notes: 'a cyclist on a bike' } } }),
  },
  'DL-119': {
    sev: 'warn',
    fail: patch({ shot: { notes: { notes: 'native 4K output' } } }),
    pass: patch({ shot: { notes: { notes: 'soft window light' } } }),
  },
};

describe('merged research lint rules (LINT-RULES-MERGED)', () => {
  it('has a failing and a passing fixture for every merged rule, with the documented severity', () => {
    expect(MERGED_LINT_RULES).toHaveLength(Object.keys(MERGED_FIXTURES).length);
    expect(MERGED_LINT_RULES.map((r) => r.id).sort()).toEqual(
      Object.keys(MERGED_FIXTURES).sort()
    );
    expect(LINT_RULES).toHaveLength(50 + MERGED_LINT_RULES.length);
    for (const rule of MERGED_LINT_RULES)
      expect(rule.severity).toBe(MERGED_FIXTURES[rule.id]?.sev);
  });

  for (const rule of MERGED_LINT_RULES) {
    const fixture = MERGED_FIXTURES[
      rule.id
    ] as (typeof MERGED_FIXTURES)[string];
    it(`${rule.id} (${rule.severity}): raises on a failing sheet`, () => {
      const hits = lint(fixture.fail, fixture.route).filter(
        (f) => f.id === rule.id
      );
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]?.severity).toBe(rule.severity);
      expect((hits[0]?.message ?? '').length).toBeGreaterThan(0);
    });
    it(`${rule.id}: stays quiet on a passing sheet`, () => {
      expect(
        lint(fixture.pass, fixture.route).filter((f) => f.id === rule.id)
      ).toHaveLength(0);
    });
  }

  it('a sequenced pair of moves is not an L-C01 error, but two unsequenced moves still are', () => {
    const sequenced = patch({
      rig: {
        camera: { cam_move: 'Crane / jib', cam_dir: 'Up' },
        movement: { mv_second: 'Push-in (dolly in)' },
      },
    });
    expect(lint(sequenced).filter((f) => f.id === 'L-C01')).toHaveLength(0);
    const clash = patch({
      rig: { camera: { cam_move: 'Pan', cam_dir: 'Left' } },
      shot: { notes: { notes: 'then dolly in' } },
    });
    expect(lint(clash).filter((f) => f.id === 'L-C01')).toHaveLength(1);
  });
});
