// A release's first look at itself, before anything is built.
//
//   tsx scripts/release-check.ts
//     On this Mac, and whenever `pnpm version` bumps the version: checks that
//     CHANGELOG.md has notes for the version package.json names.
//
//   tsx scripts/release-check.ts <tag> <notes file>
//     In the Release workflow: also checks that every secret the release needs
//     is set, naming each one missing, and that the tag names package.json's
//     version. Then writes the notes to the file; they become the release's body.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { TAG_PREFIX, missingSecrets, releaseNotes, releaseVersion } from './release.ts';

const root = resolve(import.meta.dirname, '..');
const [tag, notesFile] = process.argv.slice(2);

function fail(problem: string): never {
  process.stderr.write(`[release-check] ${problem}\n`);
  process.exit(1);
}

const packageVersion = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))).version;

if (tag !== undefined) {
  if (notesFile === undefined) {
    fail('Usage: tsx scripts/release-check.ts [<tag> <notes file>]');
  }
  const missing = missingSecrets(process.env);
  if (missing.length > 0) {
    fail(`Set these secrets on the repository ("Releasing" in the README): ${missing.join(', ')}.`);
  }
}

const version = releaseVersion(tag ?? `${TAG_PREFIX}${packageVersion}`, packageVersion);
if (!version.ok) {
  fail(version.problem);
}
const notes = releaseNotes(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version.version);
if (!notes.ok) {
  // `pnpm version` has already written the new version into package.json by now.
  const undo =
    process.env['npm_lifecycle_event'] === 'version'
      ? ' package.json was bumped all the same: put it back with "git checkout package.json".'
      : '';
  fail(`${notes.problem} Write what ${version.version} brings there first.${undo}`);
}
if (notesFile !== undefined) {
  writeFileSync(notesFile, notes.notes);
}
process.stdout.write(
  `[release-check] longo. ${version.version} has its notes${notesFile === undefined ? '' : `, written to ${notesFile}`}.\n`,
);
