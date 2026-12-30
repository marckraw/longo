// What the app does before it quits, one step after another. A step that fails
// is written down and the next one is taken all the same: whatever goes wrong
// here, the app has to be able to quit.

import { log } from './logger.ts';

export interface LastStep {
  /** For the log: what is being done */
  name: string;
  take: () => Promise<void> | void;
}

export async function takeLastSteps(steps: ReadonlyArray<LastStep>): Promise<void> {
  for (const { name, take } of steps) {
    log.info(`Quitting: ${name}`);
    try {
      // One at a time on purpose: the sessions are saved before the database closes.
      await take();
    } catch (error) {
      log.error(`Quitting: could not ${name}`, error);
    }
  }
}
