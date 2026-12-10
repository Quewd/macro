import type { EntityData } from '@entity';
import {
  favoriteEntityType,
  useAddFavoriteMutation,
  useFavoritesData,
  useRemoveFavoriteMutation,
} from '@queries/favorites/favorites';
import { createMemo } from 'solid-js';

const pinKey = (entityType: string, entityId: string) =>
  `${entityType}:${entityId}`;

/**
 * Home's Pinned section, kept in the viewer's favorites so a pin follows them
 * to every device and matches the sidebar's Favorites.
 */
export function createHomePins() {
  const favorites = useFavoritesData();
  const add = useAddFavoriteMutation();
  const remove = useRemoveFavoriteMutation();

  const order = createMemo(() => {
    const map = new Map<string, number>();
    for (const [index, favorite] of (favorites()?.favorites ?? []).entries()) {
      map.set(pinKey(favorite.entityType, favorite.entityId), index);
    }
    return map;
  });

  const pinOrder = (entity: EntityData): number | undefined => {
    const type = favoriteEntityType(entity.type);
    return type ? order().get(pinKey(type, entity.id)) : undefined;
  };

  return {
    pinOrder,
    canPin: (entity: EntityData) =>
      entity.type !== 'foreign' &&
      favoriteEntityType(entity.type) !== undefined,
    isPinned: (entity: EntityData) => pinOrder(entity) !== undefined,
    toggle: async (entity: EntityData) => {
      const entityType = favoriteEntityType(entity.type);
      if (!entityType || add.isPending || remove.isPending) return;
      const args = { entityType, entityId: entity.id };
      if (pinOrder(entity) === undefined) await add.mutateAsync(args);
      else await remove.mutateAsync(args);
    },
  };
}

export type HomePins = ReturnType<typeof createHomePins>;
