import { describe, expect, it } from 'vitest';
import {
  asCharacter,
  DEFAULT_MASCOT,
  FACE_NAMES,
  faceIndex,
  mascotRefs,
  parseMascot,
  reactTo,
} from './mascot';

// Eric 12-11: "you get to pick your character 4 kindas, the face the
// accories, etc ... i want him to be reactive to things that hes sayingf or
// your saying, he has personality".
describe("iQ's parts, as Eric's file wires them", () => {
  it('starts as Q white, just the head, first face, no gear, no animal', () => {
    expect(DEFAULT_MASCOT).toEqual({
      character: 'W',
      form: 'head',
      face: 0,
      gear: [],
      animal: 'none',
    });
    expect(FACE_NAMES).toHaveLength(47);
  });

  it('uses the dark face set on Q white and Crew, the lit set on Q black and Phantom', () => {
    const at = (character: 'W' | 'K' | 'C' | 'P') =>
      mascotRefs({ ...DEFAULT_MASCOT, character }, 3);
    expect(at('W')).toMatchObject({ head: '#q8headW', face: '#em3d' });
    expect(at('K')).toMatchObject({ head: '#q8headK', face: '#em3l' });
    expect(at('C')).toMatchObject({ head: '#q9headC', face: '#em3d' });
    expect(at('P')).toMatchObject({ head: '#q9headP', face: '#em3l' });
  });

  it('dresses the character it is: shoes, torso, hood, hoodie and animal ears follow it', () => {
    const refs = mascotRefs(
      {
        character: 'C',
        form: 'full',
        face: 0,
        gear: ['hoodie'],
        animal: 'fox',
      },
      0
    );
    expect(refs).toMatchObject({
      shoe: '#g14shoeC',
      torso: '#g14torsoC',
      hood: '#acc_hood_C',
      hoodieBody: '#acc_hoodie_C',
      animalBack: '#an_fox_b_C',
      animalFront: '#an_fox_f_C',
    });
    expect(mascotRefs(DEFAULT_MASCOT, 0).animalBack).toBe('#an_none');
  });
});

describe('the crew’s own faces', () => {
  it('draws them from the file’s own parts, lit on the dark helmets', () => {
    const face = (
      character: 'W' | 'K' | 'C' | 'P',
      name: 'Idle' | 'Crew smirk' | 'Phantom grin'
    ) => mascotRefs({ ...DEFAULT_MASCOT, character }, faceIndex(name)).face;
    expect(face('W', 'Idle')).toBe('#q8fw0');
    expect(face('K', 'Idle')).toBe('#q8fk0');
    expect(face('C', 'Crew smirk')).toBe('#q10cD');
    expect(face('P', 'Phantom grin')).toBe('#q10pL');
  });

  it('come with their guy, and never replace a face the person picked', () => {
    const phantom = asCharacter(DEFAULT_MASCOT, 'P');
    expect(phantom.face).toBe(faceIndex('Phantom grin'));
    expect(asCharacter(phantom, 'C').face).toBe(faceIndex('Crew smirk'));
    const party = { ...phantom, face: faceIndex('Party') };
    expect(asCharacter(party, 'W').face).toBe(faceIndex('Party'));
  });
});

describe('parseMascot keeps only a choice the file can draw', () => {
  it('reads a saved choice back', () => {
    const saved = {
      character: 'P',
      form: 'float',
      face: 12,
      gear: ['cap', 'shades'],
      animal: 'panda',
    };
    expect(parseMascot(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });

  it('drops anything unknown back to the default', () => {
    expect(
      parseMascot({
        character: 'Z',
        form: 'giant',
        face: 99,
        gear: ['cape', 'cap'],
        animal: 'whale',
      })
    ).toEqual({ ...DEFAULT_MASCOT, gear: ['cap'] });
    expect(parseMascot('nonsense')).toEqual(DEFAULT_MASCOT);
    expect(parseMascot(undefined)).toEqual(DEFAULT_MASCOT);
  });
});

describe('reactTo: the face iQ pulls at what is said', () => {
  const face = (text: string, who: 'iq' | 'you') => {
    const index = reactTo(text, who);
    return index === undefined ? undefined : FACE_NAMES[index];
  };

  it('laughs, swoons and celebrates', () => {
    expect(face('lol that is great', 'you')).toBe('LOL');
    expect(face('thank you so much!', 'you')).toBe('Heart eyes');
    expect(face('Done. The cut is delivered.', 'iq')).toBe('Party');
  });

  it('flinches at trouble and rolls its eyes at revision 14', () => {
    expect(face('The upload failed.', 'iq')).toBe('Shook');
    expect(face('Sorry, I couldn’t open that file.', 'iq')).toBe('Sad');
    expect(face('can you do another revision', 'you')).toBe('Eye roll');
    expect(face('this is overdue, asap', 'you')).toBe('Nervous');
    expect(face('wtf is this', 'you')).toBe('Angry');
  });

  it('thinks about a question, and has nothing to say to plain words', () => {
    expect(face('what needs me today?', 'you')).toBe('Thinking');
    expect(face('ok', 'you')).toBeUndefined();
    expect(face('', 'iq')).toBeUndefined();
  });

  it('names faces by the file’s labels', () => {
    expect(faceIndex('Loading')).toBe(29);
    expect(FACE_NAMES[faceIndex('Side-eye')]).toBe('Side-eye');
  });
});
