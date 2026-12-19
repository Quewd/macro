/**
 * Explicit compile phrases (our own wording). An option without an entry here gets the derived phrase
 * from COMPILE-RULES section 2 (parentheses removed, commas to spaces, first letter lowercased).
 * A plain string is substituted into the field's wording template; `{ full }` replaces the whole
 * clause and ignores the template. Keys are `fieldId` then the exact option label from schema.json.
 */
import type { FieldId } from './types';

export interface FullPhrase {
  full: string;
}
export type PhraseOverride = string | FullPhrase;
export type FieldPhrases = Record<string, PhraseOverride>;

const full = (text: string): FullPhrase => ({ full: text });

/** Field wording templates that replace the one in the schema (the schema's reads badly for these). */
export const TEMPLATE_OVERRIDES: Partial<Record<FieldId, string>> = {
  subj_outer: 'with {v} over it',
  subj_head: 'wearing {v}',
  subj_eyewear: 'wearing {v}',
  subj_jewel: 'wearing {v}',
  au_delivery: '{v}',
  au_pace: '{v}',
  cam_motive: '{v}',
  lt_ratio: '{v}',
  lt_tint: '{v}',
  col_lut: '{v}',
  col_lut_strength: '{v}',
  env_people: '{v}',
  env_era: '{v}',
  cam_nd: '{v}',
  cam_defect_pack: 'real-camera flaws: {v}',
  mv_start_size: '{v}',
  mv_end_size: '{v}',
  mv_texture: '{v}',
  mv_second: '{v}',
  mv_second_dir: '{v}',
};

const ND_PHRASE =
  'in bright light, shot wide open with a natural 180-degree shutter: shallow depth of field, soft background, natural motion blur';

const EG_LOOKS = [
  'EG FX6 (base)',
  'EG FX North',
  'EG FX Ohara',
  'EG FX Louise',
  'EG FX Elemental',
  'EG FX Ember',
  'EG FX Moraine',
  'EG FX Whiteout',
  'EG FX Overload',
  'EG FX Dawn',
  'EG FX Red October',
  'EG FX Wolfswood',
  'EG FX Dusk',
  'EG FX Skyfall',
  'EG FX Six Side',
  'EG FX Genesis BW',
] as const;

function egLooks(): FieldPhrases {
  const out: FieldPhrases = {};
  for (const name of EG_LOOKS)
    out[`My looks: ${name}`] = `the ${name.replace(/ \(base\)$/, '')} look`;
  return out;
}

const SIZE_SHORT: FieldPhrases = {
  'Extreme wide': 'an extreme wide shot',
  'Wide / establishing': 'a wide establishing shot',
  'Full body': 'a full-body shot',
  'Medium full (cowboy)': 'a medium-full cowboy shot',
  Medium: 'a medium shot',
  'Medium close-up': 'a medium close-up',
  'Close-up': 'a close-up',
  'Extreme close-up': 'an extreme close-up',
  'Insert / detail': 'an insert detail shot',
  Macro: 'a macro shot',
};

const MOVE_PHRASES: FieldPhrases = {
  'Static, locked-off': 'locked-off static camera',
  'Push-in (dolly in)': 'push-in',
  'Pull-back (dolly out)': 'pull-back',
  'Dolly left or right (truck)': 'truck',
  'Pedestal (rise or lower)': 'pedestal',
  'Crane / jib': 'crane',
  'Orbit / arc around subject': 'orbit',
  'Follow / tracking': 'follow',
  'Backpedal ahead of subject': 'backpedal',
  'Dolly zoom (vertigo)': 'dolly zoom',
  'Aerial / drone fly-over': 'aerial fly-over',
  'Parallax reveal (sideways slide)': 'parallax reveal',
  'Roll (camera rotation)': 'roll',
  'FPV swoop': 'FPV swoop',
  'Robot arm': 'robot arm',
  'Through-shot (camera passes through a gap)': 'through-shot',
  'Bullet time (frozen action, camera arcs)': 'bullet time',
  'Snorricam (camera locked to the subject)': 'snorricam',
  'POV / first person': 'first-person POV',
};

export const PHRASE_OVERRIDES: Partial<Record<FieldId, FieldPhrases>> = {
  subj_blocking: {
    'Centred, facing camera': 'centred, facing the camera',
    'Left third, facing right': 'in the left third of the frame, facing right',
    'Right third, facing left': 'in the right third of the frame, facing left',
    'Walking toward camera': 'walking toward the camera',
    'Walking away from camera': 'walking away from the camera',
    'Over-the-shoulder pair': 'framed as an over-the-shoulder pair',
  },
  subj_hair: {
    'Shaved or bald': full('a shaved head'),
    'Tied back': full('hair tied back'),
    Covered: full('hair covered'),
  },
  subj_skin: {
    'Natural texture, pores and fine lines':
      'natural skin texture, pores and fine lines',
    'Smooth but real': 'smooth but real skin',
  },
  subj_top: {
    'White crew-neck tee': 'a plain white crew-neck tee',
    'Black crew-neck tee': 'a plain black crew-neck tee',
    'White long-sleeve crewneck': 'a white long-sleeve crewneck',
    'Black henley': 'a black henley',
    'Cream henley': 'a cream henley',
    'Button-down shirt': 'a button-down shirt',
    Hoodie: 'a hoodie',
    'Blazer over a tee': 'a blazer over a tee',
    Polo: 'a polo shirt',
    Turtleneck: 'a turtleneck',
    'Branded tee (brand colour)': 'a tee in the brand colour',
    'Suit and tie': 'a suit and tie',
  },
  subj_sleeve: {
    'Cuffs to the wrists': 'sleeves to the wrists',
  },
  subj_outer: {
    'Denim jacket': 'a denim jacket',
    'Leather jacket': 'a leather jacket',
    'Puffer jacket': 'a puffer jacket',
    Cardigan: 'a cardigan',
    Overshirt: 'an overshirt',
  },
  subj_head: {
    'Navy baseball cap': 'a navy baseball cap',
    'Black cap': 'a black cap',
    Beanie: 'a beanie',
    'Wide-brim hat': 'a wide-brim hat',
  },
  subj_eyewear: {
    'Clear glasses': 'clear glasses',
    'Sunglasses (stay on)': 'sunglasses that stay on',
  },
  subj_jewel: {
    Watch: 'a watch',
    Chain: 'a chain',
    'Headphones around neck': 'headphones around the neck',
    Lanyard: 'a lanyard',
  },
  act_type: {
    'Talking to camera': 'talking directly to the camera',
    'Sitting back, relaxed': 'sitting back, relaxed',
  },
  act_gestures: {
    'Pointing at camera': 'pointing at the camera',
    Shrug: 'a shrug',
  },
  act_head: {
    Still: full('head and body still'),
    'Small natural nods and tilts': full('small natural head nods and tilts'),
    'Active, leaning in and out': full('active, leaning in and out'),
    'Turns toward and away': full(
      'head turning toward and away from the camera'
    ),
  },
  act_arc: {
    Builds: full('the feeling builds through the clip'),
  },
  act_eye: {
    'Straight into the lens': 'looking straight into the lens',
    'Just off camera left': 'looking just off camera left',
    'Just off camera right': 'looking just off camera right',
    'Down at a device': 'looking down at a device',
    'At a screen': 'looking at a screen',
    'At another person': 'looking at another person',
    'Up and away, thinking': 'looking up and away, thinking',
    'Closed or lowered': 'eyes closed or lowered',
  },
  act_energy: {
    '1 Very calm': 'very calm energy',
    '2 Calm': 'calm energy',
    '3 Natural conversation': 'natural conversational energy',
    '4 Lively': 'lively energy',
    '5 High energy': 'high energy',
  },
  act_motion: {
    'Almost still': full('almost no body movement'),
  },
  act_hands_vis: {
    'Yes, in frame': 'hands in frame',
    'Mostly out of frame': 'hands mostly out of frame',
    'Resting in lap or on the desk': 'hands resting in the lap or on the desk',
  },
  env_type: {
    'Home office': 'a home office',
    'Modern office': 'a modern office',
    'Dark studio room with monitors': 'a dark studio room with monitors',
    'Seamless studio backdrop': full('in front of a seamless studio backdrop'),
    'Living room': 'a living room',
    Kitchen: 'a kitchen',
    Cafe: 'a cafe',
    'Car interior': 'a car interior',
    'City street': 'a city street',
    Rooftop: full('on a rooftop'),
    Gym: 'a gym',
    Warehouse: 'a warehouse',
    'Retail store': 'a retail store',
    Beach: full('on a beach'),
    Forest: 'a forest',
    'Hotel room': 'a hotel room',
    'Conference room': 'a conference room',
    Workshop: 'a workshop',
    'Brutalist building exterior': full('outside a brutalist building'),
    'Driveway and gate': full('on a driveway by a gate'),
  },
  env_screens: {
    'Soft glow, nothing readable': full(
      'screens show only abstract glow, no readable text'
    ),
    'Abstract interface, no text': full(
      'screens show an abstract interface with no text'
    ),
    'No screens': full('no screens in shot'),
  },
  env_people: {
    'No one else': 'no one else in the scene',
  },
  env_era: {
    Today: full('present-day setting and props'),
    '2010s': full('2010s setting and props'),
    '2000s': full('2000s setting and props'),
    '1990s': full('1990s setting and props'),
    '1980s': full('1980s setting and props'),
    '1970s': full('1970s setting and props'),
    '1960s': full('1960s setting and props'),
  },
  ct_change: {
    'Mouth and lip-sync': 'mouth',
    'Facial expression': 'facial expressions',
    'Hand gestures': 'hand gestures',
    'Camera and angle': 'camera angle',
    'Background / place': 'background',
    'An object (swap)': 'the object',
    'The person (swap)': 'the person',
  },
  ct_keep: {
    'Face and identity': 'face',
    'Body and proportions': 'body proportions',
    'Camera and framing': 'camera, framing',
  },
  ct_avoid: {
    'On-screen text': 'added text',
    'Logos and watermarks': 'logos, watermarks',
  },
  au_accent: {
    'Indian English': 'Indian English',
    'Latin American Spanish': 'Latin American Spanish',
    'Castilian Spanish': 'Castilian Spanish',
    'Southern US': 'Southern US',
    'New York': 'New York',
  },
  au_delivery: {
    'Whisper, confidential': 'whispered, confidential',
  },
  au_pace: {
    Slow: 'slow pace',
    Natural: 'natural pace',
    Brisk: 'brisk pace',
    Fast: 'fast pace',
  },
  au_gender: {
    Male: 'male',
    Female: 'female',
    Neutral: 'neutral',
  },
  au_mic: {
    'Close-miked, clean': full('a close-miked, clean voice'),
    'Lav mic': full('recorded on a lav mic'),
    'Boom overhead': full('recorded with an overhead boom mic'),
    'Phone mic, natural room': full(
      'recorded on a phone mic in a natural room'
    ),
    'Distant, in the room': full('a distant voice in the room'),
  },
  au_room: {
    'Dry, treated': full('dry, treated acoustics'),
    'Small room': full('small room acoustics'),
    'Large room, echo': full('large room acoustics with echo'),
    Outdoors: full('outdoor acoustics'),
    'Car interior': full('car interior acoustics'),
  },
  au_ambient: {
    'Distant city': 'distant city sounds',
    Birds: 'birdsong',
  },
  br_rules: {
    'Keep the angle of the product': "keep the product's angle",
    'Keep the label and logo from the reference only':
      'label and logo only as in the reference',
    'Product scale relative to the hand': 'product scale true to the hand',
  },
  br_logo: {
    'Only from the reference': 'logo only as in the reference',
    'Added afterwards': 'no logo in the picture, added afterwards',
  },
  img_frame: {
    'Head and shoulders': 'framed head and shoulders',
    'Waist-up': 'framed waist-up',
    'Three-quarter': 'framed three-quarter length',
    'Full body, feet included': 'full body with the feet in frame',
    'Hands close-up': 'close-up on the hands',
  },
  img_bg: {
    'Plain studio': 'plain studio background',
    Transparent: 'transparent background',
    Blurred: 'blurred background',
  },
  cam_body: {
    'ARRI Alexa 35 (clean, natural skin, rich highlight roll-off)':
      'shot on an ARRI Alexa 35',
    'ARRI Alexa Mini LF (large format, soft and natural)':
      'shot on an ARRI Alexa Mini LF',
    'RED V-Raptor (crisp, high detail)': 'shot on a RED V-Raptor',
    'Sony Venice 2 (clean, wide latitude, cool-neutral)':
      'shot on a Sony Venice 2',
    'Sony FX6 (documentary-clean, slightly cool)': 'shot on a Sony FX6',
    'Sony FX3 (compact, clean, run-and-gun)': 'shot on a Sony FX3',
    'Sony A7C II (hybrid mirrorless, natural)': 'shot on a Sony A7C II',
    'Blackmagic URSA / Pocket Cinema (filmic, a little contrasty)':
      'shot on a Blackmagic URSA or Pocket Cinema',
    'Canon C300 / C70 (warm, pleasing skin)': 'shot on a Canon C300 or C70',
    'Canon R5 C (hybrid, natural)': 'shot on a Canon R5 C',
    'Panavision Millennium XL2 35mm film':
      'shot on a Panavision Millennium XL2 on 35mm film',
    '35mm film camera (grain, halation, warm)': 'shot on a 35mm film camera',
    '16mm film camera (visible grain, soft, textured)':
      'shot on a 16mm film camera',
    'Super 8 / 8mm film (heavy grain, soft, nostalgic)': 'shot on Super 8 film',
    'IMAX 70mm (grand format, huge detail)': 'shot on IMAX 70mm film',
    'iPhone (UGC phone video, deep focus)': 'shot on an iPhone',
    'Phone front camera selfie': 'shot on a phone front camera',
    'GoPro (ultra-wide, POV, sharp)': 'shot on a GoPro',
    'DSLR / mirrorless photo (shallow depth, clean)': 'shot on a DSLR',
    'DV camcorder (2000s home video look)': 'shot on a DV camcorder',
    'VHS camcorder (soft, smeared, tracking noise)': 'shot on a VHS camcorder',
    'CCTV / security camera (high angle, low quality)':
      'shot on a security camera',
    'Drone (aerial, stabilised wide)': 'shot on a drone camera',
    'Webcam / laptop camera (flat, low resolution)': 'shot on a webcam',
    'Cinema Studio-style generic: modular 8K digital cinema camera':
      'shot on a modular digital cinema camera',
    'Phantom Hi-Speed (ultra slow-motion clarity)':
      'shot on a Phantom high-speed camera',
    'Panavision large-format (classic Hollywood texture)':
      'shot on a Panavision large-format camera',
  },
  cam_format: {
    'Full frame': 'full-frame sensor depth of field',
    'Super 35': 'Super 35 sensor look',
    'Large format': 'large-format sensor look with soft falloff',
    'Micro four thirds (deeper focus)':
      'micro four thirds sensor, deeper focus',
    '1-inch / phone sensor (deep focus)': 'small-sensor deep focus',
    '16mm': '16mm gauge look',
    'Anamorphic 2x': '2x anamorphic widescreen look',
    'Anamorphic 1.33x': '1.33x anamorphic widescreen look',
    IMAX: 'IMAX large-format look',
  },
  cam_lens: {
    'Clean and sharp modern prime': 'a clean, sharp modern prime lens',
    'Cooke-style warm prime': 'a warm Cooke-style cinema prime',
    'Zeiss-style crisp prime': 'a crisp Zeiss-style prime lens',
    'Leica-style (rich, smooth)': 'a rich, smooth Leica-style lens',
    'Vintage prime (soft, low contrast)':
      'a soft, low-contrast vintage prime lens',
    '70s cinema prime': 'a 1970s cinema prime lens',
    'Classic anamorphic (oval bokeh, blue streak flares)':
      'a classic anamorphic lens with oval bokeh and blue streak flares',
    'Compact anamorphic': 'a compact anamorphic lens',
    'Swirl-bokeh portrait lens': 'a swirl-bokeh portrait lens',
    'Macro lens': 'a macro lens',
    'Tilt-shift': 'a tilt-shift lens',
    Fisheye: 'a fisheye lens',
    'Probe lens (deep macro)': 'a probe lens for deep macro',
    'Halation / diffusion filter look': 'a halation and diffusion filter look',
    'Phone lens': 'a phone lens',
    'Cooke S4 (creamy, warm skin)': 'a Cooke S4 lens, creamy and warm on skin',
    'Zeiss Master Prime (clinically sharp)':
      'a clinically sharp Zeiss Master Prime lens',
    'Lomo anamorphic (characterful flares)':
      'a Lomo anamorphic lens with characterful flares',
    'Helios 58 (swirly bokeh)': 'a Helios 58 lens with swirly bokeh',
    'Canon K-35 (warm vintage)': 'a warm vintage Canon K-35 lens',
  },
  cam_focal: {
    '8 mm (fisheye)': '8mm fisheye perspective',
    '14 mm ultra-wide': '14mm ultra-wide perspective',
    '18 mm': '18mm wide perspective',
    '24 mm wide': '24mm wide perspective',
    '28 mm': '28mm wide-normal perspective',
    '35 mm natural': '35mm natural cinematic perspective',
    '40 mm': '40mm natural perspective',
    '50 mm standard': '50mm standard perspective',
    '65 mm': '65mm slightly compressed perspective',
    '85 mm portrait': '85mm portrait perspective with flattering compression',
    '100 mm': '100mm compressed perspective',
    '135 mm telephoto': '135mm telephoto compression',
    '200 mm+ long lens': '200mm long-lens compression',
    'Phone main (about 26 mm)': 'phone main-camera perspective, about 26mm',
  },
  cam_aperture: {
    'f/1.2 (razor-thin focus)': 'aperture f/1.2, razor-thin focus',
    'f/1.4': 'aperture f/1.4, very shallow depth of field',
    'f/2': 'aperture f/2, shallow depth of field',
    'f/2.8': 'aperture f/2.8, shallow depth of field',
    'f/4 (balanced)': 'aperture f/4, balanced depth of field',
    'f/5.6': 'aperture f/5.6, moderate depth of field',
    'f/8': 'aperture f/8, deep depth of field',
    'f/11 (deep focus)': 'aperture f/11, deep focus',
    'f/16+ (everything sharp)': 'aperture f/16, everything sharp',
  },
  cam_dof: {
    'Deep focus, everything sharp': 'deep focus, everything sharp',
    'Moderate, background slightly soft':
      'moderate depth of field, background slightly soft',
    'Shallow, background soft': 'shallow depth of field, soft background',
    'Very shallow, creamy': 'very shallow depth of field, creamy background',
    'Focus pull / rack focus': 'a focus pull between planes',
  },
  cam_shutter: {
    'Natural 180 degrees': 'natural motion blur',
    'Crisp, little blur (90 degrees)': 'crisp motion with little blur',
    'Streaky, extra blur (360 degrees)': 'streaky motion with extra blur',
    'Stutter (45 degrees, action look)': 'a staccato stutter, action look',
  },
  cam_filter: {
    'Black Pro-Mist (soft glow)':
      'a Black Pro-Mist filter with soft highlight glow',
    'Hollywood Black Magic': 'a Hollywood Black Magic diffusion filter',
    'ND filter (motion-blur control)': 'an ND filter for motion-blur control',
    'Circular polariser (cuts glare)': 'a circular polariser cutting glare',
    'Streak / anamorphic flare filter':
      'a streak filter with anamorphic flares',
    'Soft-focus filter': 'a soft-focus filter',
    Vignette: 'a light vignette',
  },
  cam_artifacts: {
    'Chromatic aberration (edge fringing)':
      'chromatic aberration with edge fringing',
    'Breathing on focus': 'focus breathing',
  },
  cam_size: {
    'Extreme wide': 'an extreme wide shot',
    'Wide / establishing': 'a wide establishing shot',
    'Full body': 'a full-body shot',
    'Medium full (cowboy)': 'a medium-full cowboy shot',
    Medium: 'a medium shot',
    'Medium close-up':
      'a medium close-up from just above the head to mid-chest',
    'Close-up': 'a close-up on the face',
    'Extreme close-up': 'an extreme close-up',
    'Insert / detail': 'an insert detail shot',
    Macro: 'a macro shot',
  },
  cam_angle: {
    'Eye level': 'at eye level',
    'Slightly high': 'from slightly above',
    'High angle': 'from a high angle',
    'Top-down (overhead)': 'from directly overhead',
    'Slightly low': 'from slightly below',
    'Low angle': 'from a low angle',
    'Ground level': 'from ground level',
    'Dutch tilt': 'with a Dutch tilt',
    'Over-the-shoulder': 'over the shoulder',
    'Point of view': "from the subject's point of view",
    'Profile (side)': 'in profile',
    'Three-quarter': 'from a three-quarter angle',
    'Front-on': 'front-on',
    'From behind': 'from behind',
    'Selfie angle': 'at a handheld selfie angle',
  },
  cam_height: {
    'Eye level': 'eye',
    'Above head': 'above-head',
    'Aerial (high above)': 'aerial',
  },
  cam_azimuth: {
    Front: 'at the front',
    'Front, 30 degrees left': '30 degrees left of front',
    'Front, 30 degrees right': '30 degrees right of front',
    'Three-quarter left (45 degrees)': 'at three-quarter left, 45 degrees',
    'Three-quarter right (45 degrees)': 'at three-quarter right, 45 degrees',
    'Side left (90 degrees)': 'at the left side, 90 degrees',
    'Side right (90 degrees)': 'at the right side, 90 degrees',
    'Behind-left': 'behind and to the left',
    'Behind-right': 'behind and to the right',
    'Directly behind': 'directly behind',
  },
  cam_distance: {
    "Very close (arm's length)": "very close, at arm's length",
    'Close (1 m)': 'close, about 1 m away',
    'Conversational (2 m)': 'conversational distance, about 2 m',
    'Far (4 m)': 'far, about 4 m away',
    'Very far (10 m+)': 'very far, over 10 m away',
  },
  cam_move: MOVE_PHRASES,
  mv_second: MOVE_PHRASES,
  cam_speed: {
    'Snap (very fast)': 'very fast',
    Medium: 'medium-speed',
  },
  cam_ease: {
    'Holds, then moves': 'holds, then moves',
    'Moves, then holds': 'moves, then holds',
  },
  cam_amount: {
    'Full reveal (empty to full framing)': full(
      'a full reveal from empty to full framing'
    ),
  },
  cam_cause: {
    'The camera moves, the subject holds still in the world':
      'the camera moves while the subject holds still in the world',
    'Both move': 'both the camera and the subject move',
    "Nothing moves except the subject's performance":
      "only the subject's performance moves",
  },
  cam_motive: {
    'No reason, just style': 'the move is purely stylistic',
    'Follows a hand': 'the move follows a hand',
    'Reveals the subject': 'the move reveals the subject',
    'Reveals the place': 'the move reveals the place',
    'Follows the action': 'the move follows the action',
    'Follows their gaze': 'the move follows their gaze',
    'Emphasises a line': 'the move emphasises a line of dialogue',
    'Builds tension': 'the move builds tension',
    'Shows scale': 'the move shows scale',
  },
  cam_comp: {
    Centred: 'centred composition',
    'Rule of thirds, subject left':
      'rule-of-thirds composition with the subject left',
    'Rule of thirds, subject right':
      'rule-of-thirds composition with the subject right',
    'Negative space left': 'negative space on the left',
    'Negative space right': 'negative space on the right',
    'Tight headroom': 'tight headroom',
    'Lots of headroom': 'generous headroom',
    'Lead room in front': 'lead room in front of the subject',
    Symmetrical: 'symmetrical composition',
    'Diagonal leading lines': 'diagonal leading lines',
    'Frame within a frame': 'a frame within a frame',
    'Title-safe space above and below': 'clear space above and below',
  },
  cam_cuts: {
    'One continuous take, no cuts': 'one continuous photographic take, no cuts',
    'Hard cuts allowed (multi-shot)': 'hard cuts between shots allowed',
    'Match cut': 'a match cut',
  },
  cam_support: {
    'Tripod, locked': 'locked on a tripod',
    Monopod: 'on a monopod',
    'Handheld, steady': 'handheld, steady',
    'Handheld, documentary': 'handheld, documentary style',
    'Shoulder rig': 'on a shoulder rig',
    Gimbal: 'on a gimbal',
    Steadicam: 'on a Steadicam',
    Slider: 'on a slider',
    'Dolly on track': 'on a dolly on track',
    'Jib / crane': 'on a jib arm',
    'Cable cam': 'on a cable cam',
    Drone: 'on a drone',
    'Car mount': 'mounted on a car',
    'Chest / body mount': 'on a chest mount',
    'Selfie arm': 'on a selfie arm',
    'Robotic arm': 'on a robotic arm',
    'Tabletop macro rail': 'on a tabletop macro rail',
  },
  cam_nd: {
    'ND 0.3 (1 stop)': full(ND_PHRASE),
    'ND 0.6 (2 stops)': full(ND_PHRASE),
    'ND 0.9 (3 stops)': full(ND_PHRASE),
    'ND 1.2 (4 stops)': full(ND_PHRASE),
    'ND 1.8 (6 stops)': full(ND_PHRASE),
    'Variable ND (about 2 to 5 stops)': full(ND_PHRASE),
  },
  cam_pol: {
    'Circular polariser (less glare, richer sky)':
      'a circular polariser for less glare and a richer sky',
    'Black Pro-Mist 1/4 (soft glow)':
      'soft highlight glow from a Black Pro-Mist 1/4 filter',
    'Black Pro-Mist 1/2 (heavier glow)':
      'heavier highlight glow from a Black Pro-Mist 1/2 filter',
    'Diffusion (Hollywood Black Magic)': 'Hollywood Black Magic diffusion',
    'Streak filter (blue anamorphic streak)': 'a blue anamorphic streak',
    'Soft-focus': 'a soft-focus look',
    'Graduated ND (darker sky)': 'a graduated ND for a darker sky',
  },
  lt_time: {
    'Pre-dawn': 'pre-dawn light',
    Sunrise: 'sunrise light',
    Morning: 'bright morning light',
    Midday: 'midday light',
    Afternoon: 'afternoon light',
    'Golden hour': 'golden-hour light',
    Sunset: 'sunset light',
    'Blue hour': 'blue-hour light',
    Dusk: 'dusk light',
    Night: 'night light',
    'Late night, only lamps': 'late night, lit only by lamps',
    'Indoor, time not visible': 'indoor light, time of day not visible',
  },
  lt_weather: {
    'Overcast, flat and soft': 'overcast, flat and soft',
    'Partly cloudy, drifting shadows': 'partly cloudy, with drifting shadows',
  },
  lt_source: {
    Softbox: 'a softbox',
    'LED panel': 'an LED panel',
    'Tungsten practical lamp': 'a tungsten practical lamp',
    'Neon sign': 'a neon sign',
    'Candle / firelight': 'candle or firelight',
    'Ring light': 'a ring light',
    'Overhead fluorescent': 'overhead fluorescent light',
    'Street lamp': 'a street lamp',
    'Bounce card': 'a bounce card',
    'Practical LED strip': 'a practical LED strip',
  },
  lt_style: {
    'Butterfly / clamshell': 'butterfly or clamshell',
    'Broad light': 'broad',
    'Short light': 'short',
    'Rim / back light': 'rim and back',
    'Soft top light': 'soft top',
    'Underlight (horror)': 'dramatic under',
    'Hard side light': 'hard side',
  },
  lt_dir: {
    "From camera left (9 o'clock)": 'from camera left',
    "From camera right (3 o'clock)": 'from camera right',
    'From front-left, 45 degrees': 'from front-left, 45 degrees',
    'From front-right, 45 degrees': 'from front-right, 45 degrees',
    "From above (12 o'clock)": 'from above',
    'From behind (back-lit)': 'from behind, back-lit',
    'Direct side (90 degrees)': 'from the direct side, 90 degrees',
  },
  lt_height: {
    'Low (below the face)': 'low, below the face',
    'Eye level': 'at eye level',
    'High (45 degrees up)': 'high, 45 degrees up',
  },
  lt_quality: {
    'Hard, crisp shadows': 'hard, crisp-shadowed',
  },
  lt_diffuse: {
    'Large softbox': 'a large softbox',
    'Bounce off a wall': 'light bounced off a wall',
    'Sheer curtain': 'light through a sheer curtain',
  },
  lt_fill: {
    'No fill (deep shadows)': 'no fill, deep shadows',
    'A little fill': 'gentle fill',
    'Equal fill (flat)': 'equal fill, flat',
  },
  lt_ratio: {
    '1:1 flat': 'flat contrast',
    '2:1 soft': 'soft contrast',
    '4:1 natural': 'natural contrast',
    '8:1 dramatic': 'dramatic contrast',
    '16:1 low-key': 'very low-key contrast',
  },
  lt_kelvin: {
    '1900 K candle': 'candle-warm, about 1900 K',
    '2700 K warm bulb': 'warm bulb light, about 2700 K',
    '3200 K tungsten': 'warm about 3200 K',
    '4000 K neutral warm': 'neutral-warm, about 4000 K',
    '4500 K soft morning': 'soft morning white, about 4500 K',
    '5000 K neutral': 'neutral white, about 5000 K',
    '5600 K daylight': 'daylight-balanced, about 5600 K',
    '6500 K overcast': 'cool overcast white, about 6500 K',
    '7500 K shade': 'cool shade light, about 7500 K',
    '9000 K blue hour': 'deep blue-hour cool, about 9000 K',
    'Mixed: warm lamps, cool window':
      'mixed light: warm lamps against a cool window',
    'Mixed: cyan screen, amber accents':
      'mixed light: cyan screen glow with amber accents',
  },
  lt_tint: {
    'Slight magenta': 'a slight magenta tint',
    'Slight green': 'a slight green tint',
  },
  lt_level: {
    'Candlelit, about 10 lux': 'dim intimate candlelight',
    'Dim lamp, about 450 lm bulb (about 50 lux)': 'dim intimate lamp light',
    'Evening living room, about 100 lux': 'low warm evening room light',
    'Bright office, about 500 lux': 'bright even office light',
    'Overcast daylight, about 10,000 lux': 'bright diffuse overcast daylight',
    'Window light, about 3,000 lux': 'strong soft window light',
    'Direct sun, about 100,000 lux': 'intense direct sun',
    'TV studio, about 1,000 lux': 'bright even studio light',
  },
  lt_stops: {
    '-2 stops (dark, moody)': 'underexposed by two stops, dark and moody',
    '-1 stop (low exposure)': 'low exposure',
    '+1 stop (bright)': 'bright exposure',
    '+2 stops (airy high-key)': 'airy, bright high-key exposure',
  },
  lt_highlights: {
    'Soft roll-off, nothing clipped':
      'soft highlight roll-off, nothing clipped',
    Crisp: 'crisp highlights',
    'Glowing bloom': 'glowing highlight bloom',
  },
  lt_shadows: {
    'Retain shadow depth, no milky blacks':
      'retain shadow depth, no milky lifted blacks',
    'Lifted, faded blacks': 'lifted, faded blacks',
  },
  st_look: {
    'Photoreal live action': 'photographic live-action footage',
    'iPhone UGC': 'iPhone UGC footage',
    Documentary: 'documentary footage',
    'Commercial polish': 'polished commercial footage',
    'Cinematic film': 'cinematic film footage',
    '16mm film': '16mm film footage',
    'Early-2000s DV home video': 'early-2000s DV home video',
    VHS: 'VHS tape footage',
    'Black and white': 'black and white footage',
    Anime: 'anime-style animation',
    '3D cartoon': '3D cartoon animation',
    'Claymation / stop motion': 'claymation stop-motion',
    '2D illustration': '2D illustrated animation',
    'Comic book': 'comic-book style',
    Painterly: 'painterly style',
    'Clay / white-model render': 'clay white-model render',
    'Music video': 'music-video style',
    'Product macro': 'product macro footage',
  },
  col_lut: egLooks(),
  col_lut_strength: {
    Full: 'full-strength',
  },
  col_sat: {
    'Very saturated': full('very saturated colour'),
  },
  pst_halation: {
    'Subtle halation': 'subtle halation on highlights',
    'Strong halation': 'strong halation on highlights',
    'Soft bloom': 'soft highlight bloom',
  },
  pst_sharp: {
    Soft: 'soft, gentle sharpness',
    Crisp: 'crisp sharpness',
  },
  pst_speed: {
    'Slow motion (generate slow, play faster later)':
      'slow motion, generated slow for later playback',
    'Slow motion (kept slow)': 'slow motion',
  },
  pst_safe: {
    'Clear lower third': 'clear lower third',
    'Clear top and bottom (title-safe)': 'clear top and bottom',
    'Vertical reel safe area (top 12 percent, bottom 20 percent)':
      'the vertical reel safe area, top 12 percent and bottom 20 percent',
    'Subject high in frame, space below': 'subject high in frame, space below',
  },
  tm_hook: {
    'Opens on a held look': 'opens on a held look',
  },
  tm_join: {
    'Continues the previous clip':
      'continues the previous clip from its final pose, position, camera vector, light and sound tail',
    'The next clip continues from this one':
      'ends on a pose, position, camera vector and light that the next clip can continue from',
  },
  pst_lut: egLooks(),
  cam_fov: {
    '180 degrees': '180 degrees',
  },
  mv_start_size: SIZE_SHORT,
  mv_end_size: SIZE_SHORT,
  mv_texture: {
    'Micro handheld': 'a subtle handheld micro-shake',
    'Handheld drift': 'natural handheld drift',
    Stabilised: 'smooth stabilised movement',
    Locked: 'locked down, no shake',
  },
  cam_defect_pack: {
    'Timestamp overlay': 'a timestamp overlay',
  },
};
