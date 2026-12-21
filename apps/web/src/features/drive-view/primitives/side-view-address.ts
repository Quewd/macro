import {
  type AssetsSideView,
  assetsSideView,
  setAssetsSideView,
} from '@app/features/quewd-data/sounds-open';
import { createEffect, on, untrack } from 'solid-js';

/** The Assets pages that have an address of their own (`?drive.view=`). */
const ADDRESSED_VIEWS = [
  'recordings',
  'media',
  'sounds',
  'luts',
  'overlays',
  'transitions',
] as const satisfies readonly AssetsSideView[];

type AddressedView = (typeof ADDRESSED_VIEWS)[number];

/** The page an address value names, or undefined for none or an unknown one. */
export function sideViewFromAddress(
  value: string | undefined
): AddressedView | undefined {
  return ADDRESSED_VIEWS.find((view) => view === value);
}

/**
 * The page on screen as the address holds it: '' for the folder view. An
 * imported folder has its own `imported` address, so it is '' here too.
 */
export function addressForSideView(view: AssetsSideView | undefined): string {
  return sideViewFromAddress(view) ?? '';
}

/** The page on screen, as the address holds it. */
export const shownSideView = () => addressForSideView(assetsSideView());

/**
 * Gives Recordings, Media and the other Assets pages their own address, as
 * `linkImportedFolderToAddress` does for imported folders: opening one adds a
 * history step, so Back leaves it, and a reload or a pasted link reopens it.
 */
export function linkSideViewToAddress(address: {
  read: () => string;
  write: (view: string) => void;
}) {
  createEffect(
    on(address.read, (value) => {
      const view = sideViewFromAddress(value);
      if (view) {
        if (assetsSideView() !== view) setAssetsSideView(view);
      } else if (untrack(shownSideView)) setAssetsSideView(undefined);
    })
  );
  createEffect(
    on(
      shownSideView,
      (view) => {
        if (view !== untrack(address.read)) address.write(view);
      },
      { defer: true }
    )
  );
}

/**
 * Joins address changes made in the same tick into one write, so changing two
 * address fields at once adds one history step, not two.
 */
export function batchAddressWrites<T extends object>(
  write: (patch: Partial<T>) => void
) {
  let pending: Partial<T> | undefined;
  return (patch: Partial<T>) => {
    if (!pending) {
      pending = {};
      queueMicrotask(() => {
        const next = pending ?? {};
        pending = undefined;
        write(next);
      });
    }
    Object.assign(pending, patch);
  };
}
