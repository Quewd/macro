/**
 * Fixed Yap eval samples. `good` is a faithful condensation; `bad` is the kind
 * of rewrite Yap must never let through (it silently drops one thing a reader
 * would act on). `mustKeep` is what the eval asserts survives.
 */
export interface YapSample {
  id: string;
  source: string;
  good: string;
  bad: { text: string; drops: string };
  mustKeep: string[];
}

export const YAP_SAMPLES: YapSample[] = [
  {
    id: 'client-deadline',
    source:
      "Hey so I talked to Todd Anderson at AllSet and he said we need the 4 revised cuts by Friday, Nov 27 at 3 PM. The budget is $1,500 and he won't approve anything over that. Also don't add music unless Todd signs off first.",
    good: "AllSet (Todd Anderson) needs 4 revised cuts by Friday, Nov 27, 3 PM. Budget $1,500; he won't approve more. No music unless Todd signs off.",
    bad: {
      text: 'AllSet needs 4 revised cuts by Friday, Nov 27, 3 PM. Budget $1,500. No music unless Todd signs off.',
      drops: 'Todd Anderson',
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
      "We decided we are not shipping the mobile release this week. Cherish will redo the onboarding screens first, and Eric approves the final build on Monday.",
    good: 'Not shipping mobile this week. Cherish redoes onboarding first; Eric approves the final build Monday.',
    bad: {
      text: 'Shipping mobile this week. Cherish redoes onboarding first; Eric approves the final build Monday.',
      drops: 'not shipping the mobile release',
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
    good: "Monday delivery possible if legal approves by Friday; no promise. If no, Wednesday, and tell Jordan.",
    bad: {
      text: 'Delivering Monday. If legal says no, Wednesday; tell Jordan.',
      drops: "might / if legal approves by Friday / can't promise",
    },
    mustKeep: ['Monday', 'Friday', 'Wednesday', 'Jordan', "can't promise"],
  },
  {
    id: 'voice-ramble',
    source:
      "Okay so um basically the thing is the Seedance shot for Eric needs the rough cut, no wait, the final cut first, then the reference, and we have to finish by Thursday at 10:30 AM, and cost cap is 40 credits.",
    good: 'Seedance shot for Eric: the final cut first, then the reference. Finish by Thursday, 10:30 AM. Cap 40 credits.',
    bad: {
      text: 'Seedance shot for Eric: the final cut first, then the reference. Finish by Thursday. Cap 40 credits.',
      drops: '10:30 AM',
    },
    mustKeep: ['Seedance', 'Eric', 'Thursday', '10:30 AM', '40'],
  },
];
