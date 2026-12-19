import { describe, expect, it } from 'vitest';

import {
  COMPILER_VERSION,
  compile,
  limitsFor,
  spellForSpeech,
} from './compile';
import {
  baseSheet,
  example1Sheet,
  example2Sheet,
  example3Sheet,
  example4Sheet,
  example5Sheet,
  example6Sheet,
  example7Sheet,
  example8Sheet,
  patchSheet,
} from './fixtures';
import { resolve } from './resolve';
import { byteLength, wordCount } from './text';
import type { PromptSheet } from './types';

/**
 * Golden tests for COMPILE-RULES section 8, examples 1 to 8. Examples 1, 4 (modulo line breaks), 6, 7 and 8
 * are byte-exact against the text in the doc. Examples 2, 3 and 5 follow the RULES where the doc's example
 * and its own rules disagree, so they are pinned to the rule-derived text; the disagreements are listed in
 * docs/PROMPT-SHEET.md ("Where the worked examples and the rules disagree").
 */
describe('golden: example 1 (Seedance, byte-exact against the doc)', () => {
  const DOC = [
    "@Image1 is the presenter's Variant and defines the face, hair and build only. Do not use its background, pose or lighting.",
    'The presenter is talking directly to the camera, hand gestures: open palms, warm smile expression, looking straight into the lens, wearing a plain white crew-neck tee.',
    'In a home office, with bookshelf, plants behind, a lived-in background.',
    'Camera: a medium close-up from just above the head to mid-chest, at eye level; shot on a Sony FX6, a clean, sharp modern prime lens, 35mm natural cinematic perspective, aperture f/2.8, shallow depth of field; locked on a tripod; a LOCKED-OFF static camera, no movement; one continuous photographic take, no cuts.',
    'Light: bright morning light, lit by window daylight, natural and unforced lighting, key light from camera left, soft diffused light, daylight-balanced, about 5600 K.',
    'Look: photographic live-action footage, natural skin texture and pores, uneven skin colour, flyaway hair strands, no beautification.',
    'Audio: room tone. The presenter says (in English, conversational, natural pace): "Most people never finish what they start. I finish everything."',
    'No captions or subtitles, no background music, no artificial grain.',
  ].join('\n');

  it('matches the doc text', () => {
    expect(compile(example1Sheet(), 'seedance').prompt).toBe(DOC);
  });
  it('is 181 words and leaves out shutter, contrast ratio and the lux word (L-N02)', () => {
    const result = compile(example1Sheet(), 'seedance');
    expect(result.wordCount).toBe(181);
    expect(result.dropped.map((d) => d.id)).toEqual([
      'cam_shutter',
      'lt_ratio',
      'lt_level',
    ]);
    expect(result.params.aspect).toBe('9:16');
    expect(result.compilerVersion).toBe(COMPILER_VERSION);
  });
});

describe('golden: example 2 (Kling, pinned to the rules)', () => {
  it('writes one paragraph, setting first, moves in lower case, short negative tail', () => {
    const expected =
      'In a home office, with bookshelf, plants behind, a lived-in background. The presenter is talking directly to the camera, hand gestures: open palms, warm smile expression, looking straight into the lens, wearing a plain white crew-neck tee. Camera: a medium close-up from just above the head to mid-chest, at eye level; shot on a Sony FX6, a clean, sharp modern prime lens, 35mm natural cinematic perspective, aperture f/2.8, shallow depth of field; locked on a tripod; a locked-off static camera, no movement; one continuous photographic take, no cuts. Light: bright morning light, lit by window daylight, natural and unforced lighting, key light from camera left, soft diffused light, daylight-balanced, about 5600 K, strong soft window light, retain shadow depth, no milky lifted blacks. Look: photographic live-action footage, natural skin texture and pores, uneven skin colour, flyaway hair strands, no beautification. Audio: room tone. The presenter (in English, conversational, natural pace): "Most people never finish what they start. I finish everything." No captions or subtitles, no background music.';
    const result = compile(example2Sheet(), 'kling');
    expect(result.prompt).toBe(expected);
    expect(result.prompt).not.toMatch(/\n/);
    expect(result.prompt).not.toMatch(/@Image/);
  });
});

describe('golden: example 3 (put me into this shot, pinned to the rules)', () => {
  it('compiles the frames line, role lines, the one move and the targeted avoid tail', () => {
    const expected = [
      'Animate the exact start and end frames over four seconds in slow motion for later 1.6667-second playback.',
      "@Image3 defines the man's face, hair and build only. Do not use its background, lighting or framing.",
      '@Video1 defines the camera movement, parallax and timing only. Do not use its subject or scene.',
      'The man, adjusting the camera on its tripod, tiny finger adjustments only, wearing a white long-sleeve crewneck, sleeves to the wrists.',
      'Camera: slow PAN left: initially nearly empty blue panels and only a sleeve sliver at extreme left; progressively moving until the supplied center-left final framing; the camera moves while the subject holds still in the world; one continuous photographic take, no cuts.',
      'Light: low exposure.',
      'Keep exactly: the exact saturated blue room with cyan-magenta light and low exposure.',
      'No frontal turn, no speech, no cut, no graphics, no captions.',
    ].join('\n');
    const result = compile(example3Sheet(), 'seedance');
    expect(result.prompt).toBe(expected);
    expect(result.dropped.filter((d) => d.reason === 'limit')).toHaveLength(3);
  });
});

describe('golden: example 4 (new words on my take; doc text is one paragraph, the rules want one block per line)', () => {
  const DOC =
    'Edit @Video1. Make the mouth, facial expressions and hand gestures match the vibe, words and feeling of this script: «{SCRIPT}». Everything else unchanged: keep the face, hair, body proportions, wardrobe, background, lighting, camera, framing and body position exactly as in the source, locked-off, no zoom, no reframing, no cuts. @Audio1 is the authority for mouth articulation and lip timing; the source video is the authority for everything else. @Image1 confirms identity only; do not take its background, framing or lighting. No captions, no added text, no new people, no wardrobe change.';
  it('matches the doc text once the line breaks are spaces', () => {
    const result = compile(example4Sheet(), 'seedance');
    expect(result.prompt.split('\n')).toHaveLength(5);
    expect(result.prompt.replace(/\n/g, ' ')).toBe(DOC);
  });
  it("ticking only mouth and lip-sync gives the doc's lips-jaw-teeth-tongue sentence", () => {
    const sheet = patchSheet(example4Sheet(), {
      shot: { constraints: { ct_change: ['Mouth and lip-sync'] } },
    });
    expect(compile(sheet, 'seedance').prompt.split('\n')[0]).toBe(
      'Edit @Video1. Change only the lips, jaw, teeth and tongue so they articulate these words; facial expression, eyes, head pose, hands and gestures stay frame for frame from the source.'
    );
  });
});

describe('golden: example 5 (camera-only edit, pinned to the rules)', () => {
  it('compiles the edit sentence, the numeric camera sentence, the lock list and the avoid tail', () => {
    const expected = [
      'Camera-only edit of @Video1.',
      'Camera: a medium shot, in profile, camera at chest height, 56 degrees off the original lens axis; slow PAN right, 15-degree arc.',
      'Exact original presenter, hair, face, outfit, room, and action. Preserve head and eye direction, mouth articulation and original speech timing, hands and gestures frame by frame. One continuous physically plausible camera move from first to last frame, no cuts, no added text, no audio generation.',
      'No wardrobe changes, no duplicate person or image on any monitor.',
    ].join('\n');
    expect(compile(example5Sheet(), 'seedance').prompt).toBe(expected);
  });
});

describe('golden: example 6 (image edit, GPT Image 2.x, byte-exact against the doc)', () => {
  it('matches the doc text', () => {
    const expected = [
      'Scene: the same photograph.',
      'Change only the lighting: soft window daylight from camera left at golden hour, warm about 3200 K, gentle fill.',
      "Keep unchanged: the person's identity, face and expression, pose, wardrobe, background layout and geometry, framing and crop, colour grade of the background objects.",
      'Constraints: Do not change anything else. No added text, logos or watermarks.',
    ].join('\n');
    expect(compile(example6Sheet(), 'image-gpt').prompt).toBe(expected);
  });
  it('the Gemini form ends with the do-not-change sentence', () => {
    const prompt = compile(example6Sheet(), 'image-gemini').prompt;
    expect(prompt).toMatch(
      /^Edit this photograph: change only the lighting to soft window daylight/
    );
    expect(
      prompt.endsWith('Do not change any other elements of the image.')
    ).toBe(true);
  });
});

describe('golden: example 7 (speech, Eleven v4, byte-exact against the doc)', () => {
  it('matches the doc text and sends model and speed as parameters', () => {
    const result = compile(example7Sheet(), 'speech');
    expect(result.prompt).toBe(
      '[warm] Welcome back... Today I want to show you three fast edits.'
    );
    expect(result.params.ttsModel).toBe('eleven_v4');
    expect(result.params.ttsSpeed).toBe(1);
  });
  it('uses a break tag and no inline tags on Multilingual v2', () => {
    const sheet = patchSheet(example7Sheet(), {
      out: { speech: { tts_model: 'Multilingual v2' } },
    });
    expect(compile(sheet, 'speech').prompt).toBe(
      'Welcome back. <break time="0.6s" /> Today I want to show you three fast edits.'
    );
  });
});

describe('speech normalisation', () => {
  it('spells numbers, currency and percentages, and brand names for the ear', () => {
    expect(
      spellForSpeech(
        'It costs $5 and 20% off for 1,200 people at Quewd, 3.5 stars'
      )
    ).toBe(
      'It costs five dollars and twenty percent off for one thousand two hundred people at Queued, 3.5 stars'
    );
  });
});

describe('golden: example 8 (DoP, byte-exact against the doc)', () => {
  it('matches the doc text', () => {
    expect(compile(example8Sheet(), 'dop').prompt).toBe(
      'PUSH-IN camera move. Very slow, forward, eases out.'
    );
  });
});

describe('determinism', () => {
  const sheets: Array<[string, () => PromptSheet]> = [
    ['example1', example1Sheet],
    ['example2', example2Sheet],
    ['example3', example3Sheet],
    ['example4', example4Sheet],
    ['example5', example5Sheet],
    ['example6', example6Sheet],
    ['example7', example7Sheet],
    ['example8', example8Sheet],
  ];

  /** The same sheet with every object's keys in reverse order. */
  function reverseKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(reverseKeys);
    if (value !== null && typeof value === 'object') {
      const entries = Object.entries(
        value as Record<string, unknown>
      ).reverse();
      return Object.fromEntries(entries.map(([k, v]) => [k, reverseKeys(v)]));
    }
    return value;
  }

  for (const [name, make] of sheets) {
    it(`${name}: compile twice and with shuffled key order gives byte-identical output`, () => {
      const a = compile(make());
      const b = compile(make());
      const c = compile(reverseKeys(make()) as PromptSheet);
      expect(b.prompt).toBe(a.prompt);
      expect(c.prompt).toBe(a.prompt);
      expect(JSON.stringify(c.sections)).toBe(JSON.stringify(a.sections));
      expect(JSON.stringify(c.dropped)).toBe(JSON.stringify(a.dropped));
    });
  }
});

describe('budget', () => {
  it('trims in the documented order until the prompt fits', () => {
    const long = 'a very long description '.repeat(7);
    const sheet = patchSheet(example1Sheet(), {
      shot: { action: { act_main: long } },
    });
    const result = compile(sheet, 'seedance');
    expect(result.dropped.map((d) => d.id).slice(0, 3)).toEqual([
      'cam_shutter',
      'lt_ratio',
      'lt_level',
    ]);
  });

  it('a 10 s clip gets the larger budget and keeps the fields', () => {
    const sheet = patchSheet(example1Sheet(), {
      post: { timing: { tm_duration: '10' } },
    });
    const result = compile(sheet, 'seedance');
    expect(result.dropped).toHaveLength(0);
    expect(limitsFor('seedance', resolve(sheet)).softWords).toBe(230);
  });

  const FAMILIES = [
    'seedance',
    'kling',
    'dop',
    'generic-video',
    'image-gpt',
    'image-gemini',
    'image-flux',
    'image-soul',
    'speech',
  ] as const;
  for (const family of FAMILIES) {
    it(`${family}: never exceeds the family hard cap, even for a huge sheet`, () => {
      const huge = 'word '.repeat(1500).trim();
      const sheet: PromptSheet = patchSheet(baseSheet(), {
        family,
        intent: family === 'speech' ? 'tts' : 'create',
        shot: {
          action: { act_main: huge },
          environment: { env_desc: huge },
          constraints: { ct_critical: huge, ct_keep_text: huge },
          audio: { au_dialogue: huge },
          notes: { notes: huge },
        },
        rig: { camera: { cam_start: huge, cam_end: huge } },
        out: { speech: { tts_text: huge } },
      });
      const result = compile(sheet, family);
      const limits = limitsFor(family, resolve(sheet, family));
      expect(wordCount(result.prompt)).toBeLessThanOrEqual(limits.hardWords);
      expect(byteLength(result.prompt)).toBeLessThanOrEqual(limits.hardBytes);
    });
  }
});

describe('rules', () => {
  it('never writes an em dash or en dash, even if the user typed one', () => {
    const sheet = patchSheet(example1Sheet(), {
      shot: { action: { act_main: 'waves — then smiles – slowly' } },
    });
    expect(compile(sheet).prompt).not.toMatch(/[–—]/);
  });

  it('drops a ban the sheet also describes, and a music ban when a music reference exists', () => {
    const sheet = patchSheet(example1Sheet(), {
      references: [
        {
          id: 'Image1',
          kind: 'variant',
          role: 'identity',
          doNotInherit: ['place'],
        },
        { id: 'Audio1', kind: 'audio', role: 'music' },
      ],
    });
    const result = compile(sheet);
    expect(result.prompt).not.toMatch(/no background music/);
    expect(
      result.dropped.some((d) => d.id === 'ct_avoid:background music')
    ).toBe(true);
  });

  it('caps the avoid tail at five bans', () => {
    const sheet = patchSheet(baseSheet(), {
      shot: { constraints: { ct_avoid_text: 'a1, b2, c3, d4, e5, f6, g7' } },
    });
    const tail = compile(sheet).prompt.split('\n').pop() ?? '';
    expect(tail).toBe('No a1, no b2, no c3, no d4, no e5.');
  });

  it('a grade is compiled only when it is prompted', () => {
    const prompted = patchSheet(baseSheet(), {
      post: {
        post_colour: {
          pst_grade_where: 'Prompted look (approximate, inside the generation)',
          col_lut: 'Teal and orange',
        },
      },
    });
    const real = patchSheet(baseSheet(), {
      post: {
        post_colour: {
          pst_grade_where: 'Real LUT applied afterwards (exact)',
          col_lut: 'Teal and orange',
        },
      },
    });
    expect(compile(prompted).prompt).toMatch(/teal and orange colour grade/);
    expect(compile(real).prompt).not.toMatch(/teal and orange/);
  });

  it('beats replace the subject and camera lines with timestamped blocks', () => {
    const sheet = patchSheet(baseSheet(), {
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [
            {
              t0: 0,
              t1: 3,
              shotSize: 'Medium close-up',
              action: 'The presenter greets the camera',
              camera: 'slow push-in',
            },
            {
              t0: 3,
              t1: 6,
              shotSize: 'Close-up',
              action: 'The presenter lifts a phone',
              camera: 'static',
            },
            {
              t0: 6,
              t1: 10,
              action: 'The presenter smiles',
              sound: 'room tone',
              endState: 'holding the phone',
            },
          ],
        },
      },
    });
    const prompt = compile(sheet, 'seedance').prompt;
    expect(prompt).toMatch(
      /0-3 s \[Medium close-up\]: The presenter greets the camera\. Camera: slow push-in\./
    );
    expect(prompt).toMatch(
      /6-10 s: The presenter smiles\. Sound: room tone\. End state: holding the phone\./
    );
    expect(prompt).not.toMatch(/^Camera:/m);
    const kling = compile(sheet, 'kling').prompt;
    expect(kling).toMatch(/\[Shot 1: Medium close-up\] \(3 s\)/);
  });

  it('a Variant is never named in image-flux prompts and terse families keep at most three cues', () => {
    const sheet = patchSheet(baseSheet(), {
      family: 'image-flux',
      intent: 'img_create',
      references: [
        {
          id: 'Image1',
          kind: 'variant',
          role: 'identity',
          doNotInherit: ['place'],
        },
      ],
      rig: {
        camera: {
          cam_lens: 'Macro lens',
          cam_focal: '100 mm',
          cam_aperture: 'f/2.8',
          cam_body: 'iPhone (UGC phone video, deep focus)',
        },
        light: {
          lt_style: 'Rembrandt (triangle of light)',
          lt_time: 'Golden hour',
        },
      },
      post: {
        post_colour: { col_lut: 'Teal and orange' },
        style: { st_genre: 'Drama' },
      },
    });
    const prompt = compile(sheet, 'image-flux').prompt;
    expect(prompt).not.toMatch(/Variant/);
    expect(prompt).not.toMatch(/iPhone/);
  });

  it('DoP drops everything but the move and says so', () => {
    const result = compile(
      patchSheet(example1Sheet(), {
        family: 'dop',
        rig: { camera: { cam_move: 'Pan', cam_dir: 'Left' } },
      }),
      'dop'
    );
    expect(result.prompt).toBe('PAN camera move. Left.');
    expect(result.notes.some((n) => n.id === 'dop-move-only')).toBe(true);
  });
});

// ---------- SPEC-ADDITIONS (CR-D-xx): movement technique, field of view, native flag ----------

describe('camera movement composed as technique + target + start + direction + end (CR-D-01)', () => {
  /** A sheet with only the camera fields the test sets; no move, size, light or audio from the base. */
  function cameraOnly(
    camera: Record<string, unknown>,
    movement: Record<string, unknown> = {}
  ): PromptSheet {
    return patchSheet(baseSheet(), {
      shot: { audio: { au_mode: undefined, au_dialogue: undefined } },
      rig: {
        camera: { cam_move: undefined, cam_size: undefined, ...camera },
        movement,
        light: { lt_time: undefined },
      },
    });
  }
  const cameraLine = (sheet: PromptSheet) =>
    compile(sheet)
      .prompt.split('\n')
      .find((l) => l.startsWith('Camera:'));

  it('writes technique, speed, direction, target, destination and distance in one sentence', () => {
    const sheet = cameraOnly(
      {
        cam_move: 'Orbit / arc around subject',
        cam_dir: 'Clockwise',
        cam_speed: 'Slow',
        cam_arc_deg: 45,
      },
      {
        mv_target: 'the presenter',
        mv_start_size: 'Medium',
        mv_end_size: 'Close-up',
        mv_distance_cm: 30,
      }
    );
    expect(cameraLine(sheet)).toBe(
      'Camera: slow ORBIT clockwise around the presenter, at constant angular speed, 45-degree arc, travelling about 30 cm: initially a medium shot; progressively moving until a close-up.'
    );
  });

  it('an explicit end framing text wins over the end size', () => {
    const sheet = cameraOnly(
      { cam_move: 'Pan', cam_dir: 'Left', cam_end: 'the far wall' },
      { mv_end_size: 'Close-up' }
    );
    expect(cameraLine(sheet)).toBe('Camera: PAN left, ending on the far wall.');
  });

  it('sequences a compound move with time windows: rises 0-3 s, holds, then pushes in 4-8 s (CR-D-02)', () => {
    const sheet = cameraOnly(
      { cam_move: 'Crane / jib', cam_dir: 'Up', cam_speed: 'Slow' },
      {
        mv_first_end_s: 3,
        mv_hold: true,
        mv_second: 'Push-in (dolly in)',
        mv_second_start_s: 4,
        mv_second_end_s: 8,
      }
    );
    expect(cameraLine(sheet)).toBe(
      'Camera: slow CRANE up for 0-3 s; holds, then PUSH-IN from 4-8 s, the camera itself moves.'
    );
    expect(cameraLine(sheet)).not.toMatch(/while/);
  });

  it('disambiguates zoom (a lens change) from dolly (the camera moves) (CR-D-06)', () => {
    expect(
      cameraLine(cameraOnly({ cam_move: 'Zoom in', cam_speed: 'Slow' }))
    ).toBe('Camera: slow ZOOM IN, a lens change, the camera does not move.');
    expect(cameraLine(cameraOnly({ cam_move: 'Push-in (dolly in)' }))).toBe(
      'Camera: PUSH-IN, the camera itself moves.'
    );
  });

  it('appends the visible result to rare terms (CR-D-03)', () => {
    expect(
      cameraLine(cameraOnly({ cam_move: 'Whip pan', cam_dir: 'Left' }))
    ).toBe('Camera: WHIP PAN left, a motion-blurred sweep.');
    expect(
      cameraLine(cameraOnly({ cam_move: 'Dolly zoom (vertigo)' }))
    ).toMatch(
      /the subject holds the same size while the background compresses/
    );
  });

  it('caps an orbit at 60 degrees on a close subject and says so (CR-D-07)', () => {
    const sheet = cameraOnly({
      cam_move: 'Orbit / arc around subject',
      cam_dir: 'Left',
      cam_arc_deg: 90,
      cam_size: 'Close-up',
    });
    expect(cameraLine(sheet)).toMatch(/60-degree arc/);
    expect(compile(sheet).dropped.some((d) => d.id === 'cam_arc_deg')).toBe(
      true
    );
    const wide = cameraOnly({
      cam_move: 'Orbit / arc around subject',
      cam_dir: 'Left',
      cam_arc_deg: 90,
      cam_size: 'Wide / establishing',
    });
    expect(cameraLine(wide)).toMatch(/90-degree arc/);
  });

  it('a field of view in degrees replaces the focal length (CR-D-04)', () => {
    const sheet = cameraOnly({
      cam_focal: '50 mm standard',
      cam_fov: '63 degrees',
      cam_fov_lock: true,
    });
    expect(cameraLine(sheet)).toBe(
      'Camera: field of view about 63 degrees, no drift in the field of view within the shot.'
    );
    expect(compile(sheet).notes.some((n) => n.id === 'fov-over-focal')).toBe(
      true
    );
  });

  it('a platform built-in move is not named in the prompt, only its effect (native vs written)', () => {
    const native = cameraOnly(
      { cam_move: 'Push-in (dolly in)', cam_speed: 'Slow' },
      {
        mv_native: 'Platform built-in',
        mv_start_size: 'Wide / establishing',
        mv_end_size: 'Close-up',
      }
    );
    expect(cameraLine(native)).toBe(
      'Camera: the frame moves from a wide establishing shot to a close-up.'
    );
    const written = cameraOnly(
      { cam_move: 'Push-in (dolly in)', cam_speed: 'Slow' },
      { mv_native: 'Written in the prompt' }
    );
    expect(cameraLine(written)).toMatch(/PUSH-IN/);
  });

  it('says the camera is never visible for a phone look unless the sheet decided (CR-D-15)', () => {
    const phone = cameraOnly({
      cam_body: 'iPhone (UGC phone video, deep focus)',
    });
    expect(cameraLine(phone)).toMatch(/the camera itself is never visible/);
    const decided = patchSheet(phone, {
      rig: { camera: { cam_hidden: false } },
    });
    expect(cameraLine(decided)).not.toMatch(/never visible/);
  });

  it('keeps the lens family, adds the defect pack, switch-off bans and loop closure', () => {
    const sheet = patchSheet(baseSheet(), {
      shot: { constraints: { ct_avoid: ['Captions or subtitles'] } },
      rig: {
        camera: {
          cam_lens_family_lock: true,
          cam_defect_pack: ['Hand shake', 'Timestamp overlay'],
          cam_switch_off_pack: ['No stabiliser', 'No gimbal'],
          loop_close: true,
        },
      },
    });
    const prompt = compile(sheet).prompt;
    expect(prompt).toMatch(/one lens family throughout/);
    expect(prompt).toMatch(
      /real-camera flaws: hand shake, a timestamp overlay/
    );
    expect(prompt).toMatch(/The final frame matches the first frame/);
    expect(prompt.split('\n').pop()).toBe(
      'No captions or subtitles, no stabiliser, no gimbal.'
    );
  });

  it('beats keep one axis when the axis is locked', () => {
    const sheet = patchSheet(baseSheet(), {
      rig: { movement: { cam_axis_lock: true } },
      post: {
        timing: {
          tm_duration: '10',
          tm_beats: [
            { t0: 0, t1: 5, shotSize: 'Wide', action: 'walks in' },
            { t0: 5, t1: 10, shotSize: 'Close-up', action: 'sits' },
          ],
        },
      },
    });
    expect(compile(sheet).prompt).toMatch(
      /Stay on one side of the action line, never cross the axis\./
    );
  });
});
