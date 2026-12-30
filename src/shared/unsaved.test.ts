import { describe, expect, it } from 'vitest';
import { unsavedWords } from './unsaved.ts';

describe('what is said when something could not be saved', () => {
  it('says nothing when all of it was', () => {
    expect(unsavedWords({ groups: false, settings: false })).toBeNull();
  });

  it('names what is at risk, in one note', () => {
    expect(unsavedWords({ groups: true, settings: false })).toMatch(/^Your groups could not/);
    expect(unsavedWords({ groups: false, settings: true })).toMatch(/^Your settings could not/);
    expect(unsavedWords({ groups: true, settings: true })).toMatch(
      /^Your groups and settings could not/,
    );
  });
});
