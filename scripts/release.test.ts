import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  missingSecrets,
  publishPlan,
  releaseNotes,
  releaseVersion,
} from './release.ts';

describe('missingSecrets', () => {
  it('names each secret that is not set, or is only spaces', () => {
    expect(
      missingSecrets({
        MAC_CERTIFICATE_P12: 'abc',
        MAC_CERTIFICATE_PASSWORD: '  ',
        APPLE_ID: 'someone@example.com',
      }),
    ).toEqual(['MAC_CERTIFICATE_PASSWORD', 'APPLE_APP_SPECIFIC_PASSWORD']);
  });

  it('names none when all four are set', () => {
    expect(
      missingSecrets({
        MAC_CERTIFICATE_P12: 'a',
        MAC_CERTIFICATE_PASSWORD: 'b',
        APPLE_ID: 'c',
        APPLE_APP_SPECIFIC_PASSWORD: 'd',
      }),
    ).toEqual([]);
  });
});

describe('releaseVersion', () => {
  it('reads the version off a tag that matches package.json', () => {
    expect(releaseVersion('v0.2.1', '0.2.1')).toEqual({ ok: true, version: '0.2.1' });
  });

  it('refuses a tag of another version', () => {
    expect(releaseVersion('v0.2.2', '0.2.1')).toEqual({
      ok: false,
      problem: 'v0.2.2 releases 0.2.2, but package.json says 0.2.1.',
    });
  });

  it('refuses a tag that is not a plain version', () => {
    expect(releaseVersion('v0.2.1-beta.1', '0.2.1-beta.1').ok).toBe(false);
    expect(releaseVersion('v0.2', '0.2').ok).toBe(false);
    expect(releaseVersion('0.2.1', '0.2.1').ok).toBe(false);
  });
});

describe('releaseNotes', () => {
  const changelog = [
    '# longo.',
    '',
    'What each release brings.',
    '',
    '## 0.2.1',
    '',
    '- Apple has checked this one.',
    '- And another thing.',
    '',
    '## 0.2.0',
    '',
    '- The app is now longo.',
    '',
    '## 0.1.9',
    '',
  ].join('\n');

  it('takes a version’s section, up to the next one', () => {
    expect(releaseNotes(changelog, '0.2.1')).toEqual({
      ok: true,
      notes: '- Apple has checked this one.\n- And another thing.\n',
    });
  });

  it('takes the last section to the end of the file', () => {
    expect(releaseNotes(`${changelog}\n- The last one.\n`, '0.1.9')).toEqual({
      ok: true,
      notes: '- The last one.\n',
    });
  });

  it('keeps smaller headings inside a section', () => {
    const notes = releaseNotes('## 1.0.0\n\n### Fixed\n\n- A thing.\n\n## 0.9.0\n', '1.0.0');
    expect(notes).toEqual({ ok: true, notes: '### Fixed\n\n- A thing.\n' });
  });

  it('refuses a version with no section', () => {
    expect(releaseNotes(changelog, '0.3.0')).toEqual({
      ok: false,
      problem: 'CHANGELOG.md has no "## 0.3.0" section.',
    });
  });

  it('does not take 0.2.10 for 0.2.1', () => {
    expect(releaseNotes('## 0.2.10\n\n- Ten.\n', '0.2.1').ok).toBe(false);
  });

  it('refuses a section that says nothing', () => {
    expect(releaseNotes(changelog, '0.1.9')).toEqual({
      ok: false,
      problem: 'CHANGELOG.md\'s "## 0.1.9" section says nothing.',
    });
  });
});

describe('compareVersions', () => {
  it('compares each part as a number', () => {
    expect(compareVersions('0.2.10', '0.2.9')).toBe(1);
    expect(compareVersions('0.2.0', '0.10.0')).toBe(-1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  });
});

describe('publishPlan', () => {
  const published = [
    { tagName: 'v0.2.0', isDraft: false },
    { tagName: 'v0.1.8', isDraft: false },
    { tagName: 'v0.1.10', isDraft: false },
  ];

  it('creates a release for a newer version', () => {
    expect(publishPlan('v0.2.1', published)).toEqual({ ok: true, plan: 'create' });
  });

  it('fills the draft an earlier run left', () => {
    expect(publishPlan('v0.2.1', [{ tagName: 'v0.2.1', isDraft: true }, ...published])).toEqual({
      ok: true,
      plan: 'resume-draft',
    });
  });

  it('never writes over a published release', () => {
    const plan = publishPlan('v0.2.0', published);
    expect(plan.ok).toBe(false);
    expect(plan).toMatchObject({ problem: expect.stringContaining('published already') });
  });

  it('refuses a version older than the newest published one', () => {
    const plan = publishPlan('v0.1.9', published);
    expect(plan).toMatchObject({
      ok: false,
      problem: expect.stringContaining('not newer than the newest published release, v0.2.0'),
    });
  });

  it('does not count drafts or other tags as published versions', () => {
    expect(
      publishPlan('v0.2.1', [
        { tagName: 'v0.9.0', isDraft: true },
        { tagName: 'nightly', isDraft: false },
        ...published,
      ]),
    ).toEqual({ ok: true, plan: 'create' });
  });

  it('creates the first release there is', () => {
    expect(publishPlan('v0.1.0', [])).toEqual({ ok: true, plan: 'create' });
  });
});
