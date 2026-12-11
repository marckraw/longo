import { describe, expect, it } from 'vitest';
import { findBrowsers } from './browsers.ts';

describe('findBrowsers', () => {
  // The question is put to the real macOS: every Mac has Safari, and a default browser.
  it.runIf(process.platform === 'darwin')(
    'finds the browsers on this Mac, the default first',
    async () => {
      const browsers = await findBrowsers();
      expect(browsers.length).toBeGreaterThan(0);
      expect(browsers.map((browser) => browser.name)).toContain('Safari');
      expect(browsers[0]?.isDefault).toBe(true);
      expect(browsers.filter((browser) => browser.isDefault)).toHaveLength(1);
      for (const browser of browsers) {
        expect(browser.path.endsWith('.app')).toBe(true);
        expect(browser.path).not.toContain('/Caches/');
      }
    },
    20_000,
  );

  it.runIf(process.platform !== 'darwin')('finds none anywhere else', async () => {
    expect(await findBrowsers()).toEqual([]);
  });
});
