// What a release decides before anything is built: which version a tag
// releases, what its notes are, which secrets it needs, and whether it may be
// published at all. Pure, so each rule has a test. `release-check.ts` and
// `release-plan.ts` run them, on this Mac and in the Release workflow.

export const TAG_PREFIX = 'v';

/** A plain version, with no pre-release or build part: the updater compares them. */
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export type Checked<T> = ({ ok: true } & T) | { ok: false; problem: string };

/**
 * The secrets the Release workflow needs, by the names the repository holds
 * them under: the Developer ID certificate and its password, and the Apple ID
 * and app-specific password that Apple's notary service signs in with.
 */
export const RELEASE_SECRETS = [
  'MAC_CERTIFICATE_P12',
  'MAC_CERTIFICATE_PASSWORD',
  'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
] as const;

/** The secrets a release needs that the environment does not hold. */
export function missingSecrets(env: Record<string, string | undefined>): Array<string> {
  return RELEASE_SECRETS.filter((name) => (env[name] ?? '').trim() === '');
}

/**
 * The version a tag releases, held to package.json. A tag of another version
 * would publish an app that says it is something else, and the updater would
 * offer it again and again.
 */
export function releaseVersion(tag: string, packageVersion: string): Checked<{ version: string }> {
  if (!tag.startsWith(TAG_PREFIX)) {
    return {
      ok: false,
      problem: `A release's tag starts with "${TAG_PREFIX}", and ${tag} does not.`,
    };
  }
  const version = tag.slice(TAG_PREFIX.length);
  if (!VERSION.test(version)) {
    return { ok: false, problem: `${tag} does not name a plain version (major.minor.patch).` };
  }
  if (version !== packageVersion) {
    return {
      ok: false,
      problem: `${tag} releases ${version}, but package.json says ${packageVersion}.`,
    };
  }
  return { ok: true, version };
}

/** A version's notes: its "## <version>" section of CHANGELOG.md, which has to say something. */
export function releaseNotes(changelog: string, version: string): Checked<{ notes: string }> {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${version}`);
  if (start === -1) {
    return { ok: false, problem: `CHANGELOG.md has no "## ${version}" section.` };
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const notes = rest
    .slice(0, end === -1 ? undefined : end)
    .join('\n')
    .trim();
  if (notes === '') {
    return { ok: false, problem: `CHANGELOG.md's "## ${version}" section says nothing.` };
  }
  return { ok: true, notes: `${notes}\n` };
}

function versionParts(version: string): Array<number> {
  return version.split('.').map((part) => Number.parseInt(part, 10));
}

/** -1, 0 or 1, as one plain version is below, at or above another. */
export function compareVersions(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  for (const place of [0, 1, 2]) {
    const difference = (left[place] ?? 0) - (right[place] ?? 0);
    if (difference !== 0) {
      return Math.sign(difference);
    }
  }
  return 0;
}

/** A release of the repository, as `gh release list --json tagName,isDraft` lists it. */
export interface ListedRelease {
  tagName: string;
  isDraft: boolean;
}

/**
 * Whether a tag's build may be published, and how: as a new release, or into
 * the draft an earlier run left behind. Never into a release that is already
 * published: installed apps may be reading its files at that moment, and new
 * files under them would leave a checksum that matches nothing. Never a version
 * that is not newer than the newest published one: it would become "latest",
 * and no app goes back a version. A release that is wrong is fixed by the next.
 */
export function publishPlan(
  tag: string,
  releases: ReadonlyArray<ListedRelease>,
): Checked<{ plan: 'create' | 'resume-draft' }> {
  const version = tag.slice(TAG_PREFIX.length);
  const existing = releases.find((release) => release.tagName === tag);
  if (existing !== undefined && !existing.isDraft) {
    return {
      ok: false,
      problem: `${tag} is published already, and installed apps may be reading its files, so it is never written over. Fix it with the next version.`,
    };
  }
  const newest = releases
    .flatMap((release) => {
      const published = release.tagName.slice(TAG_PREFIX.length);
      const counts =
        !release.isDraft && release.tagName.startsWith(TAG_PREFIX) && VERSION.test(published);
      return counts ? [published] : [];
    })
    .toSorted(compareVersions)
    .at(-1);
  if (newest !== undefined && compareVersions(version, newest) <= 0) {
    return {
      ok: false,
      problem: `${tag} is not newer than the newest published release, ${TAG_PREFIX}${newest}. A release only goes forward.`,
    };
  }
  return { ok: true, plan: existing === undefined ? 'create' : 'resume-draft' };
}
