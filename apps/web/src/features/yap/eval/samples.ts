/**
 * Fixed Yap eval samples. `good` is a faithful condensation; `bad` is the kind
 * of rewrite Yap must never let through (it silently drops one thing a reader
 * would act on). `mustKeep` is what the eval asserts survives.
 */
export interface YapSample {
  id: string;
  source: string;
  good: string;
  /** A rewrite that drops exactly one thing; `misses` is what the guard must report, no more. */
  bad: { text: string; drops: string; misses: string[] };
  mustKeep: string[];
}

export const YAP_SAMPLES: YapSample[] = [
  {
    id: 'client-deadline',
    source:
      "Hey so I talked to Todd Anderson at AllSet and he said we need the 4 revised cuts by Friday, Nov 27 at 3 PM. The budget is $1,500 and he won't approve anything over that. Also don't add music unless Todd signs off first.",
    good: "AllSet (Todd Anderson) needs 4 revised cuts by Friday, Nov 27, 3 PM. Budget $1,500; he won't approve more. No music unless Todd signs off.",
    bad: {
      text: "AllSet (Todd) needs 4 revised cuts by Friday, Nov 27, 3 PM. Budget $1,500; he won't approve more. No music unless Todd signs off.",
      drops: 'Anderson',
      misses: ['Anderson'],
    },
    mustKeep: [
      'Todd',
      'Anderson',
      'AllSet',
      '4',
      'Friday',
      'Nov 27',
      '3 PM',
      '$1,500',
      "won't",
      'music',
    ],
  },
  {
    id: 'decision-negation',
    source:
      'We decided we are not shipping the mobile release this week. Cherish will redo the onboarding screens first, and Eric approves the final build on Monday.',
    good: 'Not shipping mobile this week. Cherish redoes onboarding first; Eric approves the final build Monday.',
    bad: {
      text: 'Shipping mobile this week. Cherish redoes onboarding first; Eric approves the final build Monday.',
      drops: 'not shipping the mobile release',
      misses: ['We decided we are not shipping the mobile release this week.'],
    },
    mustKeep: ['Cherish', 'Eric', 'Monday', 'not shipping'],
  },
  {
    id: 'numbers-and-links',
    source:
      'Invoice 4821 is for $2,340 and is 15% over the quote. Pay it at https://quewd.com/pay/4821 before Dec 3, and send the receipt to billing@example.com.',
    good: 'Invoice 4821: $2,340, 15% over quote. Pay at https://quewd.com/pay/4821 before Dec 3; receipt to billing@example.com.',
    bad: {
      text: 'Invoice 4821: $2,340, over quote. Pay at https://quewd.com/pay/4821 before Dec 3; receipt to billing@example.com.',
      drops: '15%',
      misses: ['15%'],
    },
    mustKeep: [
      '4821',
      '$2,340',
      '15%',
      'https://quewd.com/pay/4821',
      'Dec 3',
      'billing@example.com',
    ],
  },
  {
    id: 'conditional-promise',
    source:
      "I might be able to deliver Monday if legal approves by Friday, but I can't promise it. If they say no, we move to Wednesday and tell Jordan.",
    good: 'Monday delivery possible if legal approves by Friday; no promise. If no, Wednesday, and tell Jordan.',
    bad: {
      text: 'Delivering Monday if legal approves by Friday. If they say no, Wednesday; tell Jordan.',
      drops: "might / can't promise (the hedge)",
      misses: [
        "I might be able to deliver Monday if legal approves by Friday, but I can't promise it.",
      ],
    },
    mustKeep: ['Monday', 'Friday', 'Wednesday', 'Jordan', "can't promise"],
  },
  {
    id: 'voice-ramble',
    source:
      'Okay so um basically the thing is the Seedance shot for Eric needs the rough cut, no wait, the final cut first, then the reference, and we have to finish by Thursday at 10:30 AM, and cost cap is 40 credits.',
    good: 'Seedance shot for Eric: the final cut first, then the reference. Finish by Thursday, 10:30 AM. Cap 40 credits.',
    bad: {
      text: 'Seedance shot for Eric: the final cut first, then the reference. Finish by Thursday. Cap 40 credits.',
      drops: '10:30 AM',
      misses: ['10:30 AM'],
    },
    mustKeep: ['Seedance', 'Eric', 'Thursday', '10:30 AM', '40'],
  },
  {
    id: 'negation-in-another-sentence',
    source:
      'We are not shipping the release on Friday. Eric will approve the budget, not Todd.',
    good: 'Not shipping the release Friday. Eric, not Todd, approves the budget.',
    bad: {
      text: 'Shipping the release Friday. Eric, not Todd, approves the budget.',
      drops:
        'the "not" of the first sentence (a "not" elsewhere must not cover it)',
      misses: ['We are not shipping the release on Friday.'],
    },
    mustKeep: ['not shipping', 'Friday', 'Eric', 'Todd'],
  },
  {
    id: 'only-and-except',
    source:
      'Add music only with client approval. Everyone gets the file except Jordan.',
    good: 'Music only with client approval. File to everyone except Jordan.',
    bad: {
      text: 'Music with client approval. File to everyone except Jordan.',
      drops: 'only',
      misses: ['Add music only with client approval.'],
    },
    mustKeep: ['only', 'client approval', 'except Jordan'],
  },
  {
    id: 'month-weekday-and-relative',
    source: 'Ship it Monday, then review it next week. Launch is in March.',
    good: 'Ship Monday; review next week. Launch March.',
    bad: {
      text: 'Ship Monday; review it. Launch March.',
      drops: 'next week',
      misses: ['next week'],
    },
    mustKeep: ['Monday', 'next week', 'March'],
  },
  {
    id: 'money-suffix-and-spelled-numbers',
    source:
      "The budget is $5m, split over five thousand dollars per clip, and three clips are due by ten o'clock.",
    good: 'Budget $5m; $5,000 per clip; 3 clips due by 10:00.',
    bad: {
      text: 'Budget $5k; $5,000 per clip; 3 clips due by 10:00.',
      drops: '$5m (a suffix changed: k for m)',
      misses: ['$5m'],
    },
    mustKeep: ['$5m', 'five thousand dollars', 'three clips', "ten o'clock"],
  },
];
