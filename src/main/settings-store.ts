// The settings, held in memory and written to disk after every change. What you
// see is what was chosen, whether or not it could be written down: the store
// remembers that the save failed and can try again.

import type { Settings } from '@shared/ipc.ts';

export interface SettingsStore {
  get: () => Settings;
  set: (next: Settings) => Promise<void>;
  saveFailed: () => boolean;
  retrySave: () => Promise<void>;
}

export function createSettingsStore(
  initial: Settings,
  save: (settings: Settings) => Promise<void>,
  onSaveError: (error: unknown) => void,
): SettingsStore {
  let settings = initial;
  let failed = false;

  const persist = async (): Promise<void> => {
    const saving = settings;
    let wentWrong = false;
    try {
      await save(saving);
    } catch (error) {
      wentWrong = true;
      onSaveError(error);
    }
    // Every save writes all of the settings, so only the newest one counts.
    if (saving === settings) {
      failed = wentWrong;
    }
  };

  return {
    get: () => settings,
    set: async (next) => {
      settings = next;
      await persist();
    },
    saveFailed: () => failed,
    retrySave: persist,
  };
}
