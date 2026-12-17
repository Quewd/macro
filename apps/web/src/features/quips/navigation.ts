import type { SplitContent } from '@components/app/split-layout/layoutManager';

export const QUIPS_VIEW_ID = 'quips';
export const QUIPS_PERSON_VIEW_ID = 'quips-person';
export const QUIPS_POST_VIEW_ID = 'quips-post';

export const quipsFeedContent = (): SplitContent => ({
  type: 'component',
  id: QUIPS_VIEW_ID,
});

/** A person's profile: `who` is a handle, an account id or `me`. */
export const profileContent = (who: string): SplitContent => ({
  type: 'component',
  id: QUIPS_PERSON_VIEW_ID,
  params: { who },
});

export const quipContent = (quipId: string): SplitContent => ({
  type: 'component',
  id: QUIPS_POST_VIEW_ID,
  params: { quipId },
});
