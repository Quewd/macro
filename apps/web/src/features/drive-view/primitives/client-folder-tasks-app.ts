import { t } from '@app/lib/i18n';
import { makePersistedState } from '@app/lib/persistence';
import { toast } from '@core/component/Toast/Toast';
import {
  enableDriveRedesign,
  isFeatureEnabled,
} from '@core/constant/featureFlags';
import { createTask } from '@core/util/create';
import { fireAndForget } from '@core/util/fireAndForget';
import { propertyValueToApi } from '@property/api/converters';
import { SYSTEM_PROPERTY_IDS } from '@property/identifiers';
import type { PropertyApiValues } from '@property/types';
import { cachedUserId } from '@queries/auth/cached-user-id';
import { onFolderPlaced } from '@queries/storage/folder-placed';
import { loadDriveFolders } from '@queries/storage/graphql-folders';
import { createSignal, onCleanup } from 'solid-js';
import { z } from 'zod';
import { CLIENTS_FOLDER_NAME } from '../core/asset-categories';
import { folderHasClientTask } from '../queries/client-folder-task-lookup';
import { createClientFolderTaskRule } from './client-folder-task';

const CLIENTS_ROOT_KEY = 'quewd.assets.clients-root';
const CLIENTS_ROOTS = z.record(z.string(), z.string());

/** Each user's Clients folder id, remembered on this device. */
const [clientsRoots, setClientsRoots] = makePersistedState(
  createSignal<Record<string, string>>({}),
  {
    storages: {
      restore: () => {
        const raw = localStorage.getItem(CLIENTS_ROOT_KEY);
        if (!raw) return undefined;
        const parsed = CLIENTS_ROOTS.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : undefined;
      },
      write: (value) =>
        localStorage.setItem(CLIENTS_ROOT_KEY, JSON.stringify(value)),
    },
  }
);

/** The remembered Clients folder id for `userId`, reactive. */
export function rememberedClientsRoot(userId: string | undefined) {
  return userId ? clientsRoots()[userId] : undefined;
}

export function rememberClientsRoot(userId: string, folderId: string) {
  if (clientsRoots()[userId] === folderId) return;
  setClientsRoots({ ...clientsRoots(), [userId]: folderId });
}

// Folders placed together (a bulk move) share one folder read.
let folderRead: ReturnType<typeof loadDriveFolders> | undefined;
const loadFoldersOnce = () => {
  folderRead ??= loadDriveFolders().finally(() => {
    folderRead = undefined;
  });
  return folderRead;
};

const applyClientFolderRule = createClientFolderTaskRule({
  loadFolders: loadFoldersOnce,
  userId: cachedUserId,
  rememberedRoot: rememberedClientsRoot,
  rememberRoot: rememberClientsRoot,
  hasTask: folderHasClientTask,
  createTask: async (title, properties) => {
    const userId = cachedUserId();
    const values: Array<[string, PropertyApiValues]> = [
      ...(userId
        ? [
            [
              SYSTEM_PROPERTY_IDS.ASSIGNEES,
              {
                valueType: 'ENTITY',
                refs: [{ entity_id: userId, entity_type: 'USER' }],
              },
            ] satisfies [string, PropertyApiValues],
          ]
        : []),
      ...properties,
    ];
    const id = await createTask({
      title,
      propertyValues: values.flatMap(([propertyId, value]) => {
        // As the task composer sends them with no definitions loaded.
        const api = propertyValueToApi(value, false);
        return api ? [{ propertyId, value: api }] : [];
      }),
      source: 'assets_client_folder',
    });
    return id !== undefined;
  },
  onFailed: (folder, retry) => {
    toast.failure(t('drive.clientTaskFailed', { name: folder.name }), {
      persistent: true,
      actions: [
        {
          label: t('drive.clientTaskRetry'),
          onClick: () => fireAndForget(retry(), 'drive-client-folder-task'),
        },
      ],
    });
  },
});

/**
 * Mounted once for the signed-in app: with the Assets redesign on, every folder placed directly inside
 * Clients, from any surface and whether or not Assets is open, gets its task.
 */
export function useClientFolderTasks() {
  onCleanup(
    onFolderPlaced((folder) => {
      // Clients is a category of the redesigned Assets only.
      if (!isFeatureEnabled(enableDriveRedesign)) return;
      fireAndForget(applyClientFolderRule(folder), 'drive-client-folder-task');
    })
  );
}

/**
 * Makes the Clients folder at the top of Assets and remembers it as this
 * person's Clients root. Returns its id, or undefined when it was not made.
 */
export async function makeClientsRoot(
  createFolder: (name: string, parentId: null) => Promise<string | undefined>,
  userId: string | undefined
) {
  const id = await createFolder(CLIENTS_FOLDER_NAME, null);
  if (id && userId) rememberClientsRoot(userId, id);
  return id;
}
