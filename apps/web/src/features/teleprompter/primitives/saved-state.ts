import { makePersistedState } from '@app/lib/persistence';
import { createUserScopedStorage } from '@core/util/userScopedStorage';
import { createSignal } from 'solid-js';
import {
  DEFAULT_SETTINGS,
  NO_DRAFTS,
  parseDrafts,
  parseSettings,
} from '../core/settings';

const SETTINGS = createUserScopedStorage('quewd:teleprompter-settings');
const DRAFTS = createUserScopedStorage('quewd:teleprompter-drafts');

/** The prompter's settings and the typed scripts, kept on this device. */
export function createSavedTeleprompter(userId: string) {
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
      restore: () => parseDrafts(DRAFTS.read(userId)),
      write: (value) => DRAFTS.write(userId, JSON.stringify(value)),
    },
  });
  return { settings, setSettings, drafts, setDrafts };
}
