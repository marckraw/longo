import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeLastSteps } from './last-steps.ts';
import { log } from './logger.ts';

describe('the last steps before the app quits', () => {
  beforeEach(() => {
    vi.spyOn(log, 'info').mockImplementation(() => undefined);
    vi.spyOn(log, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('are taken one after another', async () => {
    const taken: Array<string> = [];
    await takeLastSteps([
      {
        name: 'save',
        take: async () => {
          await Promise.resolve();
          taken.push('save');
        },
      },
      { name: 'close', take: () => void taken.push('close') },
    ]);
    expect(taken).toEqual(['save', 'close']);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('go on when one of them fails, and say which', async () => {
    const taken: Array<string> = [];
    const broken = new Error('disk is full');
    await takeLastSteps([
      { name: 'save', take: () => Promise.reject(broken) },
      {
        name: 'end the shells',
        take: () => {
          throw broken;
        },
      },
      { name: 'close', take: () => void taken.push('close') },
    ]);
    expect(taken).toEqual(['close']);
    expect(log.error).toHaveBeenCalledWith('Quitting: could not save', broken);
    expect(log.error).toHaveBeenCalledWith('Quitting: could not end the shells', broken);
  });
});
