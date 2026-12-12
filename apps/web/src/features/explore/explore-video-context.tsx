import { type Accessor, createContext, useContext } from 'solid-js';

/** The page's one open video, over everything else on it. */
export interface ExploreVideo {
  /** Opens a portfolio video by slug; false when the page does not have it. */
  open: (slug: string) => boolean;
  /** True while a video is open: the loops behind it rest. */
  isOpen: Accessor<boolean>;
}

const ExploreVideoContext = createContext<ExploreVideo>({
  open: () => false,
  isOpen: () => false,
});

export const ExploreVideoProvider = ExploreVideoContext.Provider;

export function useExploreVideo(): ExploreVideo {
  return useContext(ExploreVideoContext);
}
