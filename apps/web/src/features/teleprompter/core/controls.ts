/** What a key or a pedal press can do. */
export const ACTIONS = [
  'toggle',
  'back',
  'forward',
  'start',
  'rowBack',
  'rowForward',
  'slower',
  'faster',
] as const;
export type Action = (typeof ACTIONS)[number];

/** What a pedal key can be set to. */
export const PEDAL_CHOICES = [...ACTIONS, 'none'] as const;
export type PedalChoice = (typeof PEDAL_CHOICES)[number];

/** The Stream Deck Pedal's keys, left to right. */
export type PedalMap = [PedalChoice, PedalChoice, PedalChoice];
export const DEFAULT_PEDAL_MAP: PedalMap = ['back', 'toggle', 'forward'];

/**
 * Page-turn pedals type these keys: Page Up/Down or the arrows, and Space.
 * They do the same as the Stream Deck Pedal's default keys.
 */
const KEY_ACTIONS: Readonly<Record<string, Action>> = {
  ' ': 'toggle',
  PageUp: 'back',
  ArrowLeft: 'back',
  PageDown: 'forward',
  ArrowRight: 'forward',
  ArrowUp: 'rowBack',
  ArrowDown: 'rowForward',
  Home: 'start',
  '-': 'slower',
  '+': 'faster',
  '=': 'faster',
};

export interface KeyPress {
  key: string;
  repeat?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/** The action of a key press, or undefined when the key isn't the prompter's. */
export function keyAction(press: KeyPress): Action | undefined {
  if (press.altKey || press.ctrlKey || press.metaKey) return undefined;
  const action = Object.hasOwn(KEY_ACTIONS, press.key)
    ? KEY_ACTIONS[press.key]
    : undefined;
  // A key held down must not flip play and pause over and over.
  return action === 'toggle' && press.repeat ? undefined : action;
}

/** The action of pedal key `key` (0 is the left one). */
export function pedalAction(map: PedalMap, key: number): Action | undefined {
  const choice = map[key];
  return choice === undefined || choice === 'none' ? undefined : choice;
}
