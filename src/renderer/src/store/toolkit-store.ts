// What the window knows of toolkits: the one of the session on screen, and the
// landscape when that is open. Both are only ever replaced by what the main
// process says.

import { create } from 'zustand';
import type { Landscape, SessionToolkit, ToolkitLook } from '@shared/toolkit.ts';
import type { SessionId } from '@shared/types.ts';

interface ToolkitStore {
  /** The toolkit of the session on screen, or null if it has no agent whose toolkit can be told */
  current: SessionToolkit | null;
  /** True while the toolkit is open beside the terminal */
  open: boolean;
  /** The folder the landscape is of, or null before it was first opened. The app's view says if it is open. */
  landscapeFolder: string | null;
  landscape: Landscape | null;
  setOpen: (open: boolean) => void;
  /** Points the landscape at a folder and asks about it */
  lookAtFolder: (folder: string) => void;
  /** Asks for the toolkit of a session and shows it */
  loadSession: (id: SessionId | null, how: ToolkitLook) => Promise<void>;
  loadLandscape: (how: ToolkitLook) => Promise<void>;
}

/** The last request of each kind. An answer to an earlier one comes too late to be shown. */
const latest = { session: 0, landscape: 0 };

export const useToolkitStore = create<ToolkitStore>((set, get) => ({
  current: null,
  open: false,
  landscapeFolder: null,
  landscape: null,

  setOpen: (open) => set({ open }),
  lookAtFolder: (folder) => {
    const shown = get().landscape;
    set({
      landscapeFolder: folder,
      open: false,
      landscape: shown?.folder === folder ? shown : null,
    });
    void get().loadLandscape({ look: 'look', servers: true });
  },

  loadSession: async (id, how) => {
    latest.session += 1;
    const mine = latest.session;
    if (get().current?.sessionId !== id) {
      set({ current: null });
    }
    const current = id === null ? null : await window.api.toolkit.session(id, how);
    if (mine === latest.session) {
      set({ current });
    }
  },

  loadLandscape: async (how) => {
    const folder = get().landscapeFolder;
    if (folder === null) {
      return;
    }
    latest.landscape += 1;
    const mine = latest.landscape;
    const landscape = await window.api.toolkit.landscape(folder, how);
    if (mine === latest.landscape && get().landscapeFolder === folder) {
      set({ landscape });
    }
  },
}));
