// Opens a link from a terminal in a browser, and keeps the clipboard for the
// terminal's menu. What a click may open is decided in src/shared/links.ts;
// nothing else is ever passed to macOS, whatever the window asks for.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { clipboard, shell } from 'electron';
import { canOpenLink } from '@shared/links.ts';
import type { Browser } from '@shared/links.ts';
import type { OpenedLinks } from '@shared/ipc.ts';
import { log } from '../logger.ts';
import { findBrowsers } from './browsers.ts';

const run = promisify(execFile);

export interface LinksParts {
  /**
   * A QA run opens nothing on this Mac and leaves your clipboard alone. It
   * keeps what it would have opened and copied, so the run can read it back.
   */
  quiet: boolean;
}

export interface Links {
  /** Opens a web or mail address in the default browser. Anything else is refused. */
  open: (address: string) => Promise<void>;
  /** Opens it in one of the browsers `browsers` listed, and no other app */
  openWith: (address: string, browserPath: string) => Promise<void>;
  /** The browsers on this Mac, the default first */
  browsers: () => Promise<Array<Browser>>;
  copy: (text: string) => Promise<void>;
  copied: () => Promise<string>;
  /** What has been opened, for QA runs */
  opened: () => OpenedLinks;
}

/** The browsers a QA run is told about, whatever the Mac it runs on has. */
const QA_BROWSERS: Array<Browser> = [
  { name: 'Safari', path: '/Applications/Safari.app', isDefault: true },
  { name: 'Google Chrome', path: '/Applications/Google Chrome.app', isDefault: false },
];

export function createLinks(parts: LinksParts): Links {
  const record: OpenedLinks = [];
  let quietClipboard = '';
  let found: Promise<Array<Browser>> | null = null;

  const browsers = (): Promise<Array<Browser>> => {
    if (parts.quiet) {
      return Promise.resolve(QA_BROWSERS);
    }
    // Asked once: which browsers are installed does not change while the app runs
    // often enough to ask macOS every time a menu opens.
    found ??= findBrowsers().catch((error: unknown) => {
      log.warn('Could not find the browsers on this Mac', error);
      found = null;
      return [];
    });
    return found;
  };

  return {
    open: async (address) => {
      if (!canOpenLink(address)) {
        log.warn('Refused to open a link that is not a web or mail address');
        return;
      }
      record.push({ address, with: null });
      if (!parts.quiet) {
        await shell.openExternal(address);
      }
    },

    openWith: async (address, browserPath) => {
      const browser = (await browsers()).find((candidate) => candidate.path === browserPath);
      if (!canOpenLink(address) || browser === undefined) {
        log.warn('Refused to open a link with an app that is not one of the browsers offered');
        return;
      }
      record.push({ address, with: browser.name });
      if (!parts.quiet) {
        // "--" ends the options, so an address can never be read as one.
        await run('/usr/bin/open', ['-a', browser.path, '--', address]);
      }
    },

    browsers,

    copy: async (text) => {
      if (parts.quiet) {
        quietClipboard = text;
        return;
      }
      await clipboard.writeText(text);
    },

    copied: async () => (parts.quiet ? quietClipboard : clipboard.readText()),

    opened: () => record,
  };
}
