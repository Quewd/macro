// The launcher lists recent files from the app-wide list: here it is empty.
export function useQuickAccess() {
  return {
    isLoading: () => false,
    usesRecordSelection: () => false,
    usesSearchProjection: () => false,
    interactionForUser: () => undefined,
    useList: () => ({
      items: () => [],
      isLoading: () => false,
      isSearching: () => false,
      isLoadingMore: () => false,
      hasMore: () => false,
      error: () => undefined,
      windowKey: () => undefined,
      loadMore: async () => {},
    }),
  };
}
