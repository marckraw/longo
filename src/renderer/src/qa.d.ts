import type { ITheme } from '@xterm/xterm';
import type { SessionId } from '@shared/types.ts';
import type { useAppStore } from './store/app-store.ts';

declare global {
  interface Window {
    /** Present only in an automated QA run: a way in to set up and inspect the window */
    qa?: {
      store: typeof useAppStore;
      readTerminalText: (id: SessionId) => string;
      pointOfTerminalText: (id: SessionId, text: string) => { x: number; y: number } | null;
      terminalSelection: (id: SessionId) => string;
      terminalLook: (
        id: SessionId,
      ) => { theme: ITheme | undefined; minimumContrastRatio: number | undefined } | null;
    };
  }
}
