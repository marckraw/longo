// Tells you a session wants you while you are in another app: a number on the
// Dock icon, and a notification that takes you to the session when clicked.
// The window works out which sessions are waiting; this decides what to show.

import { app, Notification } from 'electron';
import { newlyWaiting, noLongerWaiting, notificationWords } from '@shared/attention.ts';
import type { Waiting } from '@shared/attention.ts';
import type { Attention } from '@shared/ipc.ts';
import type { SessionId } from '@shared/types.ts';
import { log } from './logger.ts';

export interface AttentionParts {
  /** True while the app's window is the one in front */
  inFront: () => boolean;
  /** True if notifications are wanted: the setting */
  wanted: () => boolean;
  /** Brings the window forward on a session */
  goTo: (id: SessionId) => void;
  /**
   * A QA run shows nothing on this Mac. It keeps what it would have shown, so
   * the run can read it back.
   */
  quiet: boolean;
}

export interface AttentionCentre {
  /** Takes the window's word for which sessions are waiting on you */
  report: (waiting: Array<Waiting>) => void;
  /** What has been shown, for QA runs */
  shown: () => Attention;
  /** Does what clicking a session's notification does */
  click: (id: SessionId) => void;
}

export function createAttention(parts: AttentionParts): AttentionCentre {
  let waiting: Array<Waiting> = [];
  const open = new Map<SessionId, Notification>();
  const record: Attention = { badge: 0, shown: [] };

  const takeBack = (id: SessionId): void => {
    open.get(id)?.close();
    open.delete(id);
  };

  const notify = (session: Waiting): void => {
    const words = notificationWords(session);
    record.shown.push({ id: session.id, ...words });
    if (parts.quiet || !Notification.isSupported()) {
      return;
    }
    takeBack(session.id);
    const notification = new Notification({ ...words, silent: false });
    notification.on('click', () => parts.goTo(session.id));
    notification.on('close', () => {
      if (open.get(session.id) === notification) {
        open.delete(session.id);
      }
    });
    notification.on('failed', (_event, error) => log.warn('Could not show a notification', error));
    open.set(session.id, notification);
    notification.show();
  };

  return {
    report: (now) => {
      const started = newlyWaiting(waiting, now);
      const stopped = noLongerWaiting(waiting, now);
      waiting = now;
      record.badge = now.length;
      if (!parts.quiet) {
        app.setBadgeCount(now.length);
      }
      for (const id of stopped) {
        takeBack(id);
      }
      // In front, the sidebar already says it.
      if (parts.wanted() && !parts.inFront()) {
        for (const session of started) {
          notify(session);
        }
      }
    },
    shown: () => record,
    click: (id) => {
      takeBack(id);
      parts.goTo(id);
    },
  };
}
