import { createSignal } from 'solid-js';

export const [virtualKeyboardVisible, setVirtualKeyboardVisible] =
  createSignal(false);

export const [virtualKeyboardHeight, setVirtualKeyboardHeight] =
  createSignal(0);

/**
 * How far the visual viewport sits short of the page at rest, for how the
 * phone is held now (an installed iOS app runs a status bar short). Learned
 * by the web keyboard handler; read by everything that rides the keyboard.
 */
export const [restingKeyboardGap, setRestingKeyboardGap] = createSignal(0);
