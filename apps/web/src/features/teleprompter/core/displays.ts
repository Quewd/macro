/** A display the prompter can fill. */
export interface PromptDisplay {
  id: string;
  name: string;
  width: number;
  height: number;
  /** The display the Quewd window is on. */
  current: boolean;
}

/** The display chosen last time. macOS may number it differently by now. */
export type RememberedDisplay = Pick<PromptDisplay, 'id' | 'name'>;

/**
 * The display to use: the one picked on this visit, else the one from last
 * time, else one that calls itself a prompter, else another than Quewd's own.
 * The prompter covers its display, so only a pick puts it on Quewd's.
 */
export function pickDisplay(
  displays: PromptDisplay[],
  pickedId: string | undefined,
  remembered: RememberedDisplay | null
): PromptDisplay | undefined {
  const others = displays.filter((display) => !display.current);
  const named = others.filter((display) => display.name === remembered?.name);
  return (
    displays.find((display) => display.id === pickedId) ??
    named.find((display) => display.id === remembered?.id) ??
    named[0] ??
    others.find((display) => /prompter/i.test(display.name)) ??
    others[0]
  );
}
