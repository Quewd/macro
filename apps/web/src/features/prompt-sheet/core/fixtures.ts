/**
 * Test fixtures for the prompt sheet library: the eight worked examples of COMPILE-RULES section 8
 * (as full sheets) and a clean base sheet the lint fixtures patch. Not part of the public API.
 */
import type { PromptSheet } from './types';

export type Patch = { [key: string]: unknown };

/** Deep merge for sheets: objects merge, arrays and scalars replace, `undefined` deletes the key. */
export function patchSheet(base: PromptSheet, patch: Patch): PromptSheet {
  const merge = (
    target: Record<string, unknown>,
    source: Patch
  ): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...target };
    for (const key of Object.keys(source)) {
      const value = source[key];
      const current = out[key];
      if (value === undefined) delete out[key];
      else if (
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        current !== null &&
        typeof current === 'object' &&
        !Array.isArray(current)
      ) {
        out[key] = merge(current as Record<string, unknown>, value as Patch);
      } else out[key] = value;
    }
    return out;
  };
  return merge(
    base as unknown as Record<string, unknown>,
    patch
  ) as unknown as PromptSheet;
}

/** A small valid sheet that triggers none of the error rules and has a subject, a move, light and audio. */
export function baseSheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'create',
    family: 'seedance',
    shot: {
      subject: { subj_name: 'the presenter' },
      action: { act_type: 'Talking to camera' },
      environment: { env_type: 'Home office' },
      audio: { au_mode: 'Model makes the sound', au_dialogue: 'Hello there.' },
    },
    rig: {
      camera: { cam_move: 'Static, locked-off', cam_size: 'Medium close-up' },
      light: { lt_time: 'Morning' },
    },
  };
}

/** Example 1: "me sitting in my office talking to camera", Seedance 2.5. Full form of the short-form sheet. */
export function example1Sheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'create',
    family: 'seedance',
    references: [
      {
        id: 'Image1',
        kind: 'variant',
        role: 'identity',
        doNotInherit: ['place', 'motion', 'lighting'],
      },
    ],
    shot: {
      subject: { subj_name: 'the presenter', subj_top: 'White crew-neck tee' },
      action: {
        act_type: 'Talking to camera',
        act_gestures: ['Open palms'],
        act_expr: 'Warm smile',
        act_eye: 'Straight into the lens',
      },
      environment: {
        env_type: 'Home office',
        env_dress: ['Bookshelf', 'Plants'],
        env_busy: 'Lived-in',
      },
      constraints: { ct_avoid: ['Captions or subtitles', 'Background music'] },
      audio: {
        au_lang: 'English',
        au_delivery: 'Conversational',
        au_pace: 'Natural',
        au_ambient: ['Room tone'],
        au_dialogue:
          'Most people never finish what they start. I finish everything.',
      },
    },
    rig: {
      camera: {
        cam_body: 'Sony FX6 (documentary-clean, slightly cool)',
        cam_lens: 'Clean and sharp modern prime',
        cam_focal: '35 mm natural',
        cam_aperture: 'f/2.8',
        cam_nd: 'None',
        cam_shutter: 'Natural 180 degrees',
        cam_size: 'Medium close-up',
        cam_angle: 'Eye level',
        cam_support: 'Tripod, locked',
        cam_move: 'Static, locked-off',
        cam_cuts: 'One continuous take, no cuts',
      },
      light: {
        lt_time: 'Morning',
        lt_source: ['Window daylight'],
        lt_style: 'Natural and unforced',
        lt_dir: "From camera left (9 o'clock)",
        lt_quality: 'Soft, diffused',
        lt_kelvin: '5600 K daylight',
        lt_level: 'Window light, about 3,000 lux',
        lt_ratio: '2:1 soft',
      },
    },
    post: {
      style: { st_look: 'Photoreal live action', st_real: true },
      post_colour: {
        pst_grade_where: 'Real LUT applied afterwards (exact)',
        pst_grain: 'Light 35mm grain, added afterwards',
      },
    },
    out: { output: { out_aspect: '9:16', out_res: '1080p' } },
  };
}

/** Example 2: the same shot on Kling 4.0 (this variant keeps the lux word and the shadow words, drops shutter and ratio). */
export function example2Sheet(): PromptSheet {
  return patchSheet(example1Sheet(), {
    family: 'kling',
    references: [],
    rig: {
      camera: { cam_shutter: undefined },
      light: {
        lt_ratio: undefined,
        lt_shadows: 'Retain shadow depth, no milky blacks',
      },
    },
  });
}

/** Example 3: "put me into this shot" with start and end frames (route cannot take the camera video). */
export function example3Sheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'put_in_shot',
    family: 'seedance',
    references: [
      { id: 'Image1', kind: 'image', role: 'first_frame' },
      { id: 'Image2', kind: 'image', role: 'last_frame' },
      {
        id: 'Image3',
        kind: 'image',
        role: 'identity',
        doNotInherit: ['place', 'lighting', 'framing'],
      },
      { id: 'Video1', kind: 'video', role: 'camera_motion' },
    ],
    shot: {
      subject: {
        subj_name: 'the man',
        subj_top: 'White long-sleeve crewneck',
        subj_sleeve: 'Cuffs to the wrists',
      },
      action: {
        act_main:
          'adjusting the camera on its tripod, tiny finger adjustments only',
      },
      constraints: {
        ct_keep_text:
          'the exact saturated blue room with cyan-magenta light and low exposure',
        ct_avoid_text:
          'frontal turn, speech, cut, graphics, captions, logos, glasses, tattoos',
      },
    },
    rig: {
      camera: {
        cam_match: 'Write my own move',
        cam_move: 'Pan',
        cam_dir: 'Left',
        cam_speed: 'Slow',
        cam_start:
          'nearly empty blue panels and only a sleeve sliver at extreme left',
        cam_end: 'the supplied center-left final framing',
        cam_cause: 'The camera moves, the subject holds still in the world',
        cam_cuts: 'One continuous take, no cuts',
      },
      light: { lt_stops: '-1 stop (low exposure)' },
    },
    post: {
      post_time: {
        pst_speed: 'Slow motion (generate slow, play faster later)',
        pst_playback: 1.6667,
      },
      timing: { tm_duration: '4' },
    },
  };
}

/** Example 4: new words on my take, Seedance video-edit. */
export function example4Sheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'reperform',
    tool: 'edit-video',
    family: 'seedance',
    references: [
      { id: 'Video1', kind: 'video', role: 'edit_master' },
      { id: 'Audio1', kind: 'audio', role: 'dialogue_timing' },
      {
        id: 'Image1',
        kind: 'image',
        role: 'identity',
        doNotInherit: ['place', 'framing', 'lighting'],
      },
    ],
    shot: {
      constraints: {
        ct_mode: 'Change ONLY the things I tick',
        ct_change: ['Mouth and lip-sync', 'Facial expression', 'Hand gestures'],
        ct_keep: [
          'Face and identity',
          'Hair',
          'Body and proportions',
          'Wardrobe',
          'Background',
          'Lighting',
          'Camera and framing',
          'Body position',
        ],
        ct_avoid_text: 'captions, added text, new people, wardrobe change',
      },
      audio: { au_dialogue: '{SCRIPT}' },
    },
  };
}

/** Example 5: camera-only edit (Infinite Angles style), Seedance video-edit. */
export function example5Sheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'camera_only',
    tool: 'edit-video',
    family: 'seedance',
    references: [{ id: 'Video1', kind: 'video', role: 'edit_master' }],
    shot: {
      constraints: {
        ct_avoid_text:
          'wardrobe changes, duplicate person or image on any monitor',
      },
    },
    rig: {
      camera: {
        cam_height: 'Chest',
        cam_azimuth_deg: 56,
        cam_angle: 'Profile (side)',
        cam_size: 'Medium',
        cam_move: 'Pan',
        cam_dir: 'Right',
        cam_speed: 'Slow',
        cam_arc_deg: 15,
      },
    },
  };
}

/** Example 6: image edit "change only the lighting", GPT Image 2.x. */
export function example6Sheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'img_edit',
    family: 'image-gpt',
    shot: {
      constraints: {
        ct_mode: 'Change ONLY the things I tick',
        ct_change: ['Lighting'],
        ct_keep_text:
          "the person's identity, face and expression, pose, wardrobe, background layout and geometry, framing and crop, colour grade of the background objects",
        ct_avoid: ['On-screen text', 'Logos and watermarks'],
      },
    },
    rig: {
      light: {
        lt_quality: 'Soft, diffused',
        lt_source: ['Window daylight'],
        lt_dir: "From camera left (9 o'clock)",
        lt_time: 'Golden hour',
        lt_kelvin: '3200 K tungsten',
        lt_fill: 'A little fill',
      },
    },
  };
}

/** Example 7: speech, ElevenLabs Eleven v4. `[pause]` marks the pause after the first sentence. */
export function example7Sheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'tts',
    family: 'speech',
    model: 'studio-voice',
    shot: { audio: { au_delivery: 'Warm and friendly' } },
    out: {
      speech: {
        tts_text:
          'Welcome back. [pause] Today I want to show you 3 fast edits.',
        tts_model: 'Eleven v4 (recommended)',
        tts_speed: 1,
      },
    },
  };
}

/** Example 8: DoP, the camera clause only. */
export function example8Sheet(): PromptSheet {
  return {
    sheetVersion: '1.0.0',
    intent: 'create',
    family: 'dop',
    model: 'hf-dop-turbo',
    rig: {
      camera: {
        cam_move: 'Push-in (dolly in)',
        cam_speed: 'Very slow',
        cam_dir: 'Forward (toward subject)',
        cam_ease: 'Eases out (settles at the end)',
      },
    },
  };
}
