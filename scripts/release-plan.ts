// Whether the Release workflow may publish a tag, from the repository's releases
// as `gh release list --json tagName,isDraft` wrote them:
//
//   tsx scripts/release-plan.ts <tag> <releases.json>
//
// Prints "create" or "resume-draft", or fails saying why: a published release is
// never written over, and a version only goes forward.

import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { publishPlan } from './release.ts';

const [tag, releasesFile] = process.argv.slice(2);

function fail(problem: string): never {
  process.stderr.write(`[release-plan] ${problem}\n`);
  process.exit(1);
}

if (tag === undefined || releasesFile === undefined) {
  fail('Usage: tsx scripts/release-plan.ts <tag> <releases.json>');
}
const releases = z
  .array(z.object({ tagName: z.string(), isDraft: z.boolean() }))
  .parse(JSON.parse(readFileSync(releasesFile, 'utf8')));
const plan = publishPlan(tag, releases);
if (!plan.ok) {
  fail(plan.problem);
}
process.stdout.write(`${plan.plan}\n`);
