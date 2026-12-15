/** A display the prompter can fill. */
export interface PromptDisplay {
  id: string;
  name: string;
  width: number;
  height: number;
  /** The display the Quewd window is on. */
  current: boolean;
}

/**
 * The display to use: the chosen one while it is plugged in, else one that
 * calls itself a prompter, else any other than the one Quewd is on.
 */
export function pickDisplay(
  displays: PromptDisplay[],
  chosenId: string | undefined
): PromptDisplay | undefined {
  return (
    displays.find((display) => display.id === chosenId) ??
    displays.find((display) => /prompter/i.test(display.name)) ??
    displays.find((display) => !display.current) ??
    displays[0]
  );
}
