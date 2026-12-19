import { describe, expect, it } from 'vitest';

import { missingFacts, protectedFacts } from './guard';

describe('protectedFacts', () => {
  it('finds names, numbers, money, dates, times, links and emails', () => {
    const facts = protectedFacts(
      "Hey so I talked to Todd Anderson and he said the 3 revised clips for AllSet cost $1,200 and are due Friday, Nov 27 at 3 PM. Files: https://quewd.com/f/abc123. Email todd@example.com or ping @JaneDoe. It's 15% over."
    );
    const values = facts.map((fact) => fact.text);
    expect(values).toEqual(
      expect.arrayContaining([
        'Todd',
        'Anderson',
        'AllSet',
        '3',
        '$1,200',
        'Friday',
        'Nov 27',
        '3 PM',
        'https://quewd.com/f/abc123',
        'todd@example.com',
        '@JaneDoe',
        '15%',
      ])
    );
  });

  it('does not treat sentence-initial or filler words as names', () => {
    const values = protectedFacts(
      'Please send it. So yeah. I think OK is fine. The end.'
    ).map((fact) => fact.text);
    expect(values).not.toContain('Please');
    expect(values).not.toContain('So');
    expect(values).not.toContain('I');
    expect(values).not.toContain('The');
  });

  it('keeps a name that only appears at a sentence start when it is capitalised again later', () => {
    const values = protectedFacts('Cherish called. I told Cherish yes.').map(
      (fact) => fact.text
    );
    expect(values).toContain('Cherish');
  });
});

describe('missingFacts', () => {
  it('passes a faithful condense that reformats numbers and dates', () => {
    expect(
      missingFacts(
        'Can you please send the 3 revised clips to Todd by Friday, November 27 at 3 PM? Budget is $1200.',
        'Send Todd 3 revised clips by Fri Nov 27, 3pm. Budget $1,200.'
      )
    ).toEqual([]);
  });

  it('reports every dropped name, number, date and link', () => {
    const missing = missingFacts(
      'Todd wants 4 cuts by Monday, see https://quewd.com/x/1 and cc Cherish.',
      'Todd wants cuts soon.'
    )
      .filter((fact) => fact.kind !== 'decision')
      .map((fact) => fact.text);
    expect(missing).toEqual([
      '4',
      'Monday',
      'https://quewd.com/x/1',
      'Cherish',
    ]);
  });

  it('matches a changed number as missing, not as present', () => {
    expect(
      missingFacts('Deliver 12 videos.', 'Deliver 2 videos.').map((f) => f.text)
    ).toEqual(['12']);
  });

  it('accepts possessives and case changes for names', () => {
    expect(missingFacts('Ask Todd about it.', "Ask todd's team.")).toEqual([]);
  });

  it('accepts a spelled-out small number written as a digit', () => {
    expect(missingFacts('Send 2 clips.', 'Send two clips.')).toEqual([]);
  });
});

describe('decision guard', () => {
  it('does not flag a decision whose words were only inflected (sign off / signs off)', () => {
    expect(
      missingFacts(
        "The budget is $1,500 and I won't approve anything over that. Also don't add music unless I sign off first.",
        "Budget $1,500; he won't approve more. No music unless Todd signs off."
      ).filter((fact) => fact.kind === 'decision')
    ).toEqual([]);
  });

  it('flags a flipped decision', () => {
    const missing = missingFacts(
      'We decided we are not shipping the mobile release this week.',
      'Shipping the mobile release this week.'
    );
    expect(missing.map((fact) => fact.kind)).toContain('decision');
  });
});
