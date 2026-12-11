// Asks macOS which browsers are on this Mac. There is no list to read: macOS is
// asked which apps open a web address and which open a web page, and the ones
// that do both are browsers. An app that only opens addresses (a chat app that
// takes its own links) or only pages (an editor) is not one.

import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { browsersToOffer } from '@shared/links.ts';
import type { Browser } from '@shared/links.ts';

const run = promisify(execFile);

/**
 * JavaScript for Automation, run by osascript. It only asks NSWorkspace
 * questions; it controls no other app, so macOS asks no permission for it.
 * It is given a web page on disk, because macOS answers "which apps open this
 * file" only for a file that is there.
 */
const QUESTION = `
ObjC.import("AppKit");
function run(argv) {
  const workspace = $.NSWorkspace.sharedWorkspace;
  const paths = (urls) => {
    const found = [];
    for (let index = 0; index < urls.count; index += 1) {
      found.push(ObjC.unwrap(urls.objectAtIndex(index).path));
    }
    return found;
  };
  const address = $.NSURL.URLWithString("https://example.com");
  const forAddresses = paths(workspace.URLsForApplicationsToOpenURL(address));
  const forPages = paths(workspace.URLsForApplicationsToOpenURL($.NSURL.fileURLWithPath(argv[0])));
  const usual = workspace.URLForApplicationToOpenURL(address);
  return JSON.stringify({
    apps: forAddresses.filter((path) => forPages.includes(path)),
    usual: usual.isNil() ? null : ObjC.unwrap(usual.path),
  });
}
`;

const answerSchema = z.object({ apps: z.array(z.string()), usual: z.string().nullable() });

/** The browsers on this Mac, the default first. None anywhere but on a Mac, or if macOS will not say. */
export async function findBrowsers(): Promise<Array<Browser>> {
  if (process.platform !== 'darwin') {
    return [];
  }
  const folder = await mkdtemp(join(tmpdir(), 'longo-links-'));
  const page = join(folder, 'page.html');
  await writeFile(page, '<!doctype html><title>longo.</title>\n');
  const { stdout } = await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', QUESTION, page], {
    timeout: 10_000,
  });
  const { apps, usual } = answerSchema.parse(JSON.parse(stdout));
  return browsersToOffer(apps, usual);
}
