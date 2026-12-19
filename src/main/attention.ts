// Tells you a session wants you, or has finished, while you are in another app:
// a number on the Dock icon, and a notification that takes you to the session
// when clicked. The window works out which sessions are waiting and which have
// finished; this decides what to show.

import { app, Notification } from 'electron';
import {
  finishedWords,
  newlyFinished,
  newlyWaiting,
  noLongerFinished,
  noLongerWaiting,
  notificationWords,
} from '@shared/attention.ts';
import type { Finished, NotificationWords, Waiting } from '@shared/attention.ts';
import type { Attention } from '@shared/ipc.ts';
import type { SessionId } from '@shared/types.ts';
import { log } from './logger.ts';

export interface AttentionParts {
  /** True while the app's window is the one in front */
  inFront: () => boolean;
  /** True if a notification is wanted when a session needs you or fails: the setting */
  wanted: () => boolean;
  /** True if a notification is wanted when an agent finishes: the setting */
  finishedWanted: () => boolean;
  /** Brings the window forward on a session */
  goTo: (id: SessionId) => void;
  /**
   * A QA run shows nothing on this Mac. It keeps what it would have shown, so
   * the run can read it back.
   */
  quiet: boolean;
}

export interface AttentionCentre {
  /** Takes the window's word for which sessions are waiting on you, and which have finished */
  report: (waiting: Array<Waiting>, finished: Array<Finished>) => void;
  /** The window has come to the front: what it shows no longer needs saying */
  cameForward: () => void;
  /** What has been shown, for QA runs */
  shown: () => Attention;
  /** Does what clicking a session's notification does */
  click: (id: SessionId) => void;
}

/** A notification that is up, and whether all it says is that the session is done. */
interface Open {
  notification: Notification;
  done: boolean;
}

export function createAttention(parts: AttentionParts): AttentionCentre {
  let waiting: Array<Waiting> = [];
  let finished: Array<Finished> = [];
  const open = new Map<SessionId, Open>();
  const record: Attention = { badge: 0, shown: [] };

  const takeBack = (id: SessionId): void => {
    open.get(id)?.notification.close();
    open.delete(id);
  };

  const notify = (id: SessionId, words: NotificationWords, done: boolean): void => {
    record.shown.push({ id, ...words });
    if (parts.quiet || !Notification.isSupported()) {
      return;
    }
    takeBack(id);
    const notification = new Notification({ ...words, silent: false });
    notification.on('click', () => parts.goTo(id));
    notification.on('close', () => {
      if (open.get(id)?.notification === notification) {
        open.delete(id);
      }
    });
    notification.on('failed', (_event, error) => log.warn('Could not show a notification', error));
    open.set(id, { notification, done });
    notification.show();
  };

  return {
    report: (nowWaiting, nowFinished) => {
      const started = newlyWaiting(waiting, nowWaiting);
      const ended = newlyFinished(finished, nowFinished);
      const outOfDate = [
        ...noLongerWaiting(waiting, nowWaiting),
        ...noLongerFinished(finished, nowFinished),
      ];
      waiting = nowWaiting;
      finished = nowFinished;
      record.badge = nowWaiting.length;
      if (!parts.quiet) {
        app.setBadgeCount(nowWaiting.length);
      }
      for (const id of outOfDate) {
        takeBack(id);
      }
      // In front, the sidebar already says it.
      if (parts.inFront()) {
        return;
      }
      if (parts.wanted()) {
        for (const session of started) {
          notify(session.id, notificationWords(session), false);
        }
      }
      if (parts.finishedWanted()) {
        for (const session of ended) {
          notify(session.id, finishedWords(session), true);
        }
      }
    },
    cameForward: () => {
      for (const [id, { done }] of open) {
        if (done) {
          takeBack(id);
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
