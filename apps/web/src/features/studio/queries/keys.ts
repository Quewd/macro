import { createQueryKeys } from '@lukemorales/query-key-factory';

export const studioKeys = createQueryKeys('studio', {
  history: (tool: string) => [tool],
  assetsFolder: null,
});
