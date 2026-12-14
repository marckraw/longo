// Keeps the toolkit of the session on screen current. Looking is cheap and asks
// nothing unless an agent's settings changed, so it is done at the moments
// something could have: never on a timer.

import { useEffect } from 'react';
import { toolkitAgentOf } from '@shared/toolkit.ts';
import { useAppStore } from '@/store/app-store.ts';
import { useToolkitStore } from '@/store/toolkit-store.ts';

export function useToolkits(): void {
  const selectedId = useAppStore((state) => state.selectedId);
  const session = useAppStore((state) =>
    state.sessions.find((candidate) => candidate.id === state.selectedId),
  );
  // A turn that starts or ends is when a conversation's record says more.
  const doing = useAppStore((state) =>
    state.selectedId ? state.statuses[state.selectedId]?.state : undefined,
  );
  const open = useToolkitStore((state) => state.open);
  // Answering an agent's question whether to trust the folder is when it can first be asked.
  const running = session !== undefined && session.agentSays !== null;
  const agent = session ? toolkitAgentOf(session.foreground) : null;
  const folder = session?.cwd;

  useEffect(() => {
    const { loadSession } = useToolkitStore.getState();
    void loadSession(agent === null ? null : selectedId, { look: 'look', servers: open });
  }, [selectedId, agent, folder, doing, running, open]);

  useEffect(() => {
    const look = (how: 'kept' | 'look'): void => {
      const { current, open: shown, loadSession, loadLandscape } = useToolkitStore.getState();
      if (current) {
        void loadSession(current.sessionId, { look: how, servers: how === 'look' && shown });
      }
      if (useAppStore.getState().view === 'landscape') {
        void loadLandscape({ look: how, servers: how === 'look' });
      }
    };
    const onFocus = (): void => look('look');
    const stop = window.api.toolkit.onChange(() => look('kept'));
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      window.removeEventListener('focus', onFocus);
    };
  }, []);
}
