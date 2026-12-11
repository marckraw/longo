import { describe, expect, it } from 'vitest';
import { addressSide, appName, browsersToOffer, canOpenLink, shortAddress } from './links.ts';

describe('canOpenLink', () => {
  it('opens web and mail addresses', () => {
    expect(canOpenLink('https://puls.mrck.dev/d/c7a61da2?page=460:7')).toBe(true);
    expect(canOpenLink('http://localhost:4747/')).toBe(true);
    expect(canOpenLink('mailto:someone@example.com')).toBe(true);
  });

  it('does not open a file, another app, or a script', () => {
    expect(canOpenLink('file:///etc/passwd')).toBe(false);
    expect(canOpenLink('vscode://file/Users/me/x.ts')).toBe(false);
    expect(canOpenLink('x-apple.systempreferences:com.apple.preference.security')).toBe(false);
    expect(canOpenLink('javascript:alert(1)')).toBe(false);
  });

  it('does not open what is not an address at all', () => {
    expect(canOpenLink('')).toBe(false);
    expect(canOpenLink('not a link')).toBe(false);
    expect(canOpenLink('example.com/path')).toBe(false);
    expect(canOpenLink(`https://example.com/${'x'.repeat(5000)}`)).toBe(false);
  });
});

describe('shortAddress', () => {
  it('drops "https://" and nothing else', () => {
    expect(shortAddress('https://github.com/marckraw/longo/pull/12')).toBe(
      'github.com/marckraw/longo/pull/12',
    );
    expect(shortAddress('http://localhost:4747/')).toBe('http://localhost:4747/');
    expect(shortAddress('mailto:someone@example.com')).toBe('mailto:someone@example.com');
  });
});

describe('appName', () => {
  it('is the app without its folder and its ending', () => {
    expect(appName('/Applications/Brave Browser.app')).toBe('Brave Browser');
    expect(appName('/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app')).toBe(
      'Safari',
    );
    expect(appName('/Applications/Zen.app/')).toBe('Zen');
  });
});

describe('browsersToOffer', () => {
  // What macOS answered on the Mac this was written on.
  const apps = [
    '/Applications/Brave Browser.app',
    '/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app',
    '/Applications/Google Chrome.app',
    '/Users/me/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app',
    '/Applications/Zen.app',
    '/Users/me/Library/Caches/com.brave.Browser/org.sparkle-project.Sparkle/PersistentDownloads/x/Brave Browser.app',
  ];

  it('lists each browser once, the default first, and leaves out copies in a cache', () => {
    expect(browsersToOffer(apps, '/Applications/Google Chrome.app')).toEqual([
      { name: 'Google Chrome', path: '/Applications/Google Chrome.app', isDefault: true },
      { name: 'Brave Browser', path: '/Applications/Brave Browser.app', isDefault: false },
      {
        name: 'Safari',
        path: '/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app',
        isDefault: false,
      },
      { name: 'Zen', path: '/Applications/Zen.app', isDefault: false },
    ]);
  });

  it('keeps the order macOS gave when it names no default', () => {
    expect(browsersToOffer(apps, null).map((browser) => browser.name)).toEqual([
      'Brave Browser',
      'Safari',
      'Google Chrome',
      'Zen',
    ]);
    expect(browsersToOffer(apps, null).some((browser) => browser.isDefault)).toBe(false);
  });

  it('offers nothing when there is nothing, or nothing that is an app', () => {
    expect(browsersToOffer([], null)).toEqual([]);
    expect(browsersToOffer(['/usr/bin/open', ''], null)).toEqual([]);
  });
});

describe('addressSide', () => {
  const pane = { left: 304, top: 52, width: 1136, height: 848 };

  it('shows the address at the left of the foot', () => {
    expect(addressSide({ x: 500, y: 300 }, pane)).toBe('left');
    expect(addressSide({ x: 1300, y: 880 }, pane)).toBe('left');
  });

  it('moves it to the right when the pointer is on a link down there', () => {
    expect(addressSide({ x: 500, y: 880 }, pane)).toBe('right');
  });
});
