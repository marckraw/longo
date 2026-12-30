import { setTimeout } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import type { Settings } from '@shared/ipc.ts';
import { DEFAULT_SETTINGS } from './db/settings-repo.ts';
import { createSettingsStore } from './settings-store.ts';

const sized = (terminalFontSize: number): Settings => ({ ...DEFAULT_SETTINGS, terminalFontSize });

describe('the settings store', () => {
  it('keeps the change in memory when saving fails, and saves it on retry', async () => {
    let failing = true;
    const saved: Array<Settings> = [];
    const errors: Array<unknown> = [];
    const store = createSettingsStore(
      DEFAULT_SETTINGS,
      async (settings) => {
        if (failing) {
          throw new Error('no room');
        }
        saved.push(settings);
      },
      (error) => errors.push(error),
    );
    expect(store.saveFailed()).toBe(false);

    await store.set(sized(15));
    expect(store.get().terminalFontSize).toBe(15);
    expect(store.saveFailed()).toBe(true);
    expect(errors).toHaveLength(1);

    failing = false;
    await store.retrySave();
    expect(store.saveFailed()).toBe(false);
    expect(saved).toEqual([sized(15)]);
  });

  it('goes by the newest save, whichever ends last', async () => {
    const store = createSettingsStore(
      DEFAULT_SETTINGS,
      async (settings) => {
        if (settings.terminalFontSize === 14) {
          await setTimeout(20);
          throw new Error('no room');
        }
      },
      () => undefined,
    );
    const first = store.set(sized(14));
    await store.set(sized(15));
    await first;
    expect(store.saveFailed()).toBe(false);
  });
});
