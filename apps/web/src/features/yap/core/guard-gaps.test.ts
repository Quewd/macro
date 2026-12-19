import { describe, expect, it } from 'vitest';
import { missingFacts, unsupportedFacts } from './guard';

const lost = (source: string, output: string) =>
  missingFacts(source, output).map((fact) => fact.text);

/** Review findings 1-8 and the extras: each lossy rewrite drops only its item. */
describe('negation, hedges and conditions are checked per sentence', () => {
  it('a negation elsewhere does not cover a dropped one', () => {
    expect(
      lost(
        'We are not shipping the release. Eric will approve the budget.',
        'Shipping the release. Eric will approve the budget, not Todd.'
      ).length
    ).toBeGreaterThan(0);
  });
  it("catches a dropped hedge (might / maybe / can't promise)", () => {
    expect(
      lost(
        'I might deliver Monday if legal approves.',
        'Delivering Monday, legal approves.'
      ).length
    ).toBeGreaterThan(0);
    expect(
      lost("Ship it Friday. I can't promise the second batch.", 'Ship Friday.')
        .length
    ).toBeGreaterThan(0);
  });
  it('catches a dropped only / unless / except', () => {
    expect(
      lost(
        'Add music only with client approval.',
        'Add music with client approval.'
      ).length
    ).toBeGreaterThan(0);
    expect(
      lost('Everyone gets the file except Jordan.', 'Everyone gets the file.')
        .length
    ).toBeGreaterThan(0);
  });
  it('catches a cue-less sentence that vanished whole', () => {
    expect(
      lost(
        'Todd wants the invoice resent. The invoice number changed after the audit.',
        'Todd wants the invoice resent.'
      ).length
    ).toBeGreaterThan(0);
  });
  it('still accepts a faithful rewrite of a hedge', () => {
    expect(
      lost(
        "I might be able to deliver Monday if legal approves by Friday, but I can't promise it.",
        'Monday delivery possible if legal approves by Friday; no promise.'
      )
    ).toEqual([]);
  });
});

describe('dates and relative days', () => {
  it('Monday is not satisfied by "month"', () => {
    expect(lost('Meet on Monday.', 'Meet this month.')).toContain('Monday');
  });
  it('March is not satisfied by "market"', () => {
    expect(lost('Launch in March.', 'Launch in the market.')).toContain(
      'March'
    );
  });
  it('abbreviated and spelled months match each other', () => {
    expect(lost('Ship in Dec.', 'Ship in December.')).toEqual([]);
    expect(lost('Ship on Mar 4.', 'Ship March 4.')).toEqual([]);
    expect(lost('Ship Dec 3.', 'Ship Dec 5.')).not.toEqual([]);
  });
  it('relative days are protected', () => {
    expect(lost('Send it tomorrow.', 'Send it.')).toContain('tomorrow');
    expect(lost('Review it next week.', 'Review it.')).toContain('next week');
    expect(lost('Send it tomorrow.', 'Send it tomorrow.')).toEqual([]);
  });
});

describe('money, percent and spelled numbers', () => {
  it('$5m is not $5k', () => {
    expect(lost('Budget is $5m.', 'Budget is $5k.').length).toBeGreaterThan(0);
    expect(lost('Budget is $5m.', 'Budget $5m.')).toEqual([]);
  });
  it('money is not satisfied by a bare number', () => {
    expect(lost('Pay $5 for 5 clips.', 'Pay for 5 clips.').length).toBe(1);
  });
  it('spelled numbers are protected and compared by value', () => {
    expect(
      lost('Send three clips by three pm.', 'Send 3 clips by 3 PM.')
    ).toEqual([]);
    expect(
      lost('Send three clips by three pm.', 'Send clips.').length
    ).toBeGreaterThan(0);
    expect(lost('It costs five thousand dollars.', 'Costs $5,000.')).toEqual(
      []
    );
    expect(
      lost('It costs five thousand dollars.', 'Costs $500.').length
    ).toBeGreaterThan(0);
    expect(lost("Call at ten o'clock.", 'Call at 10:00.')).toEqual([]);
    expect(lost("Call at ten o'clock.", 'Call.').length).toBeGreaterThan(0);
  });
});

describe('names', () => {
  it('a sentence-initial name is a fact', () => {
    expect(lost('Todd will send the clips.', 'Will send the clips.')).toContain(
      'Todd'
    );
  });
  it('non-ASCII names are facts, matched without case', () => {
    expect(lost('José will call Zoë.', 'Will call.')).toEqual(
      expect.arrayContaining(['José', 'Zoë'])
    );
    expect(lost('José will call Zoë.', 'josé calls zoë.')).toEqual([]);
  });
});

describe('facts added by the rewrite', () => {
  it('flags a figure, time or link the source never had', () => {
    expect(
      unsupportedFacts('Pay $500 on Friday.', 'Pay $5,000 on Friday.').map(
        (f) => f.text
      )
    ).toEqual(['$5,000']);
    expect(
      unsupportedFacts('Send the clips.', 'Send the clips by 5 PM.').map(
        (f) => f.text
      )
    ).toEqual(['5 PM']);
    expect(unsupportedFacts('Pay $500 on Friday.', 'Pay $500 Friday.')).toEqual(
      []
    );
  });
});
