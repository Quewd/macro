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
