// What longo. could not write to disk, and what the sidebar says about it.
// Nothing changes on screen when a save fails, so it has to be said.

export interface Unsaved {
  groups: boolean;
  settings: boolean;
}

/** What to say about what could not be saved, or null when all of it was. */
export function unsavedWords({ groups, settings }: Unsaved): string | null {
  if (groups && settings) {
    return 'Your groups and settings could not be saved. The changes will be gone when you quit.';
  }
  if (groups) {
    return 'Your groups could not be saved. They will be gone when you quit.';
  }
  if (settings) {
    return 'Your settings could not be saved. The change will be gone when you quit.';
  }
  return null;
}
