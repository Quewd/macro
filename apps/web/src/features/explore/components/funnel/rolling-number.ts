/**
 * A slot-machine number for the Full Funnel band: every digit is a clipped
 * column of 0-9 that rolls (transform only) to its new value, with an
 * occasional fast "scramble" flicker on one digit and a green flash when a
 * sale lands. Imperative on purpose: values change several times a second and
 * must not touch the reactive graph. Digits are tabular, so the width never jumps
 * except when the number gains a digit (the slots are rebuilt then).
 */
export interface RollingNumberClasses {
  slot: string;
  strip: string;
  sep: string;
  flash: string;
}

export interface RollingNumber {
  readonly value: number;
  set(value: number): void;
  scramble(): void;
  flash(): void;
  destroy(): void;
}

const ROLL_MS = 560;
const SCRAMBLE_STEP_MS = 70;

export function mountRollingNumber(
  host: HTMLElement,
  initial: number,
  format: (value: number) => string,
  classes: RollingNumberClasses
): RollingNumber {
  let value = initial;
  let text = '';
  let strips: HTMLElement[] = [];
  const timers = new Set<number>();
  const flashLayer = document.createElement('span');
  flashLayer.className = classes.flash;

  const build = (next: string, digitsFrom?: string) => {
    host.textContent = '';
    strips = [];
    for (const [index, char] of next.split('').entries()) {
      if (!/\d/.test(char)) {
        const sep = document.createElement('span');
        sep.className = classes.sep;
        sep.textContent = char;
        host.append(sep);
        continue;
      }
      const slot = document.createElement('span');
      slot.className = classes.slot;
      const strip = document.createElement('span');
      strip.className = classes.strip;
      for (let digit = 0; digit <= 9; digit++) {
        const cell = document.createElement('span');
        cell.textContent = String(digit);
        strip.append(cell);
      }
      const start = digitsFrom?.[index];
      place(
        strip,
        start && /\d/.test(start) ? Number(start) : Number(char),
        false
      );
      slot.append(strip);
      host.append(slot);
      strips.push(strip);
    }
    host.append(flashLayer);
    text = next;
  };

  const shape = (value: string) => value.replace(/\d/g, '0');

  const set = (next: number) => {
    value = next;
    const formatted = format(next);
    if (shape(formatted) !== shape(text)) {
      build(formatted);
      return;
    }
    const digits = formatted.split('').filter((char) => /\d/.test(char));
    digits.forEach((digit, index) => {
      const strip = strips[index];
      if (strip && strip.dataset.digit !== digit)
        place(strip, Number(digit), true);
    });
    text = formatted;
  };

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };

  const scramble = () => {
    // Never the leading digit: it would read as a different order of magnitude.
    if (strips.length < 2) return;
    const index = 1 + Math.floor(Math.random() * (strips.length - 1));
    const strip = strips[index];
    if (!strip) return;
    const settled = Number(strip.dataset.digit ?? 0);
    const steps = 2 + Math.floor(Math.random() * 3);
    for (let step = 0; step < steps; step++)
      later(
        () =>
          place(strip, Math.floor(Math.random() * 10), true, SCRAMBLE_STEP_MS),
        step * SCRAMBLE_STEP_MS
      );
    later(() => {
      // The value may have moved on while it flickered.
      const digits = text.split('').filter((char) => /\d/.test(char));
      place(strip, Number(digits[index] ?? settled), true, 180);
    }, steps * SCRAMBLE_STEP_MS);
  };

  const flash = () => {
    if (typeof flashLayer.animate !== 'function') return;
    flashLayer.animate(
      [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }],
      {
        duration: 900,
        easing: 'ease-out',
      }
    );
    host.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.14)', offset: 0.25 },
        { transform: 'scale(1)' },
      ],
      { duration: 520, easing: 'cubic-bezier(.34,1.56,.64,1)' }
    );
  };

  // Entrance: start on random digits, then roll into the real value.
  const formatted = format(initial);
  build(
    formatted,
    formatted.replace(/\d/g, () => String(Math.floor(Math.random() * 10)))
  );
  later(() => {
    const digits = formatted.split('').filter((char) => /\d/.test(char));
    strips.forEach((strip, index) =>
      place(strip, Number(digits[index]), true, 900 + index * 90)
    );
  }, 60);

  return {
    get value() {
      return value;
    },
    set,
    scramble,
    flash,
    destroy() {
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
    },
  };
}

function place(
  strip: HTMLElement,
  digit: number,
  animate: boolean,
  ms = ROLL_MS
) {
  strip.dataset.digit = String(digit);
  strip.style.transitionDuration = animate ? `${ms}ms` : '0ms';
  strip.style.transform = `translate3d(0, ${-digit * 10}%, 0)`;
}
