import type { FacetSelection } from '@app/features/soup/filters/facets/types';
import { t } from '@app/lib/i18n';

export type DriveTab = 'owned' | 'recent' | 'shared' | 'starred' | 'trash';
export type DriveScope = 'default' | 'all' | 'attachments';
export type DriveSort = 'updated_at' | 'created_at' | 'viewed_at' | 'name';

export type DriveLocation =
  | { kind: 'tab'; tab: DriveTab }
  | { kind: 'folder'; id: string | null };

/**
 * What the Assets root (owned tab / `folder:null`) shows. `categories` is the
 * landing that mirrors the sidebar's top-level entries as cards; `projects` is
 * the top-level folder listing the Projects card opens; `clients` is the
 * Clients card before a Clients folder exists. Each has its own address and
 * header title. Reset to `categories` on every navigation so opening Assets
 * always lands on it.
 */
export type DriveRootView = 'categories' | 'projects' | 'clients';

export type DriveFolder = {
  id: string;
  name: string;
  parentId?: string | null;
};

export type DriveFolderNode = DriveFolder & { children: DriveFolderNode[] };

export type DriveState = {
  location: DriveLocation;
  scope: DriveScope;
  sort: DriveSort;
  search: string;
  facets: FacetSelection;
  expandedFolderIds: string[];
  favoritesOpen: boolean;
  databasesOpen: boolean;
  rootOpen: boolean;
  rootView: DriveRootView;
};

export const DRIVE_TABS = [
  { id: 'owned', label: 'My Assets' },
  { id: 'recent', label: 'Recent' },
  { id: 'shared', label: 'Shared with me' },
] satisfies { id: DriveTab; label: string }[];

export const DRIVE_SORT_OPTIONS = [
  { id: 'updated_at', label: 'Last modified' },
  { id: 'created_at', label: 'Created' },
  { id: 'viewed_at', label: 'Last viewed' },
  {
    id: 'name',
    get label() {
      return t('viewMenus.sortName');
    },
  },
] satisfies { id: DriveSort; label: string }[];
