import { describe, expect, it } from 'vitest';
import { translationProblems } from './guard';

const SRC =
  'Todd needs 3 clips by Friday at 3 PM, budget $1,500, see https://cal.com/e/30 or mail todd@x.com.';

describe('translationProblems (words change, figures do not)', () => {
  it('passes a faithful translation', () => {
    expect(
      translationProblems(
        SRC,
        'Todd necesita 3 clips para el viernes a las 3 PM, presupuesto $1,500, ver https://cal.com/e/30 o escribir a todd@x.com.'
      )
    ).toEqual([]);
  });

  it('reports a figure, link or address that went missing', () => {
    const lost = translationProblems(
      SRC,
      'Todd necesita 3 clips para el viernes, presupuesto $1,500.'
    );
    expect(lost).toEqual(
      expect.arrayContaining([
        expect.stringContaining('3 PM'),
        expect.stringContaining('cal.com'),
        expect.stringContaining('todd@x.com'),
      ])
    );
  });

  it('reports a figure that was added or changed', () => {
    const bad = translationProblems(
      SRC,
      'Todd necesita 3 clips el viernes, 3 PM, presupuesto $1,500 y $9, https://cal.com/e/30 todd@x.com'
    );
    expect(bad).toEqual(['added: $9']);
  });

  it('does not flag weekday or month words that were translated', () => {
    expect(
      translationProblems(
        'Meet on Friday in March.',
        'Reunión el viernes de marzo.'
      )
    ).toEqual([]);
  });
});
