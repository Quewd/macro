import { makePersistedState } from '@app/lib/persistence';
import {
  COMPOSER_STORAGE_CLEARED,
  TELEPROMPTER_EDITS,
} from '@core/auth/clear-composer-storage';
import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { makeEventListener } from '@solid-primitives/event-listener';
import { createSignal } from 'solid-js';
import {
  DEFAULT_SETTINGS,
  NO_DRAFTS,
  parseDrafts,
  parseSettings,
  type TeleprompterDrafts,
} from '../core/settings';

const SETTINGS = createUserScopedStorage('quewd:teleprompter-settings');
const OWN = createUserScopedStorage('quewd:teleprompter-own');
/** Clients' scripts, so signing out clears them. */
const EDITS = createUserScopedStorage(TELEPROMPTER_EDITS);

/**
 * The prompter's settings and the typed scripts, kept on this device.
 * `onUnsaved` runs when a script starts failing to save.
 */
export function createSavedTeleprompter(userId: string, onUnsaved: () => void) {
  let unsaved = false;
  let signedOut = false;
  makeEventListener(window, COMPOSER_STORAGE_CLEARED, () => {
    signedOut = true;
  });
  const writeDrafts = ({ own, edits }: TeleprompterDrafts) => {
    if (signedOut) return;
    const ownText = JSON.stringify({ own });
    const editsText = JSON.stringify({ edits });
    OWN.write(userId, ownText);
    EDITS.write(userId, editsText);
    // A full or blocked storage fails silently, so look.
    const failed =
      OWN.read(userId) !== ownText || EDITS.read(userId) !== editsText;
    if (failed && !unsaved) onUnsaved();
    unsaved = failed;
  };
  const [settings, setSettings] = makePersistedState(
    createSignal(DEFAULT_SETTINGS),
    {
      storages: {
        restore: () => parseSettings(SETTINGS.read(userId)),
        write: (value) => SETTINGS.write(userId, JSON.stringify(value)),
      },
    }
  );
  const [drafts, setDrafts] = makePersistedState(createSignal(NO_DRAFTS), {
    storages: {
      restore: () => ({
        own: parseDrafts(OWN.read(userId)).own,
        edits: parseDrafts(EDITS.read(userId)).edits,
      }),
      write: writeDrafts,
    },
  });
  return { settings, setSettings, drafts, setDrafts };
}
