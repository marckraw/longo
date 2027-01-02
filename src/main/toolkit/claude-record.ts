// Reads, from a conversation's own record, which skills and servers it was
// really given. Claude Code writes that down as it tells the model, so this is
// what happened, not what should have. It is tied to how Claude Code works
// today (version 2.1, December 2026).

import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { serverOfTool } from './read-claude.ts';
import { followRecords } from './record-reader.ts';
import type { RecordReader } from './record-reader.ts';

const lineSchema = z.object({
  type: z.string(),
  subtype: z.string().optional(),
  timestamp: z.string().optional(),
  isSidechain: z.boolean().optional(),
  attachment: z.unknown().optional(),
});
const listingSchema = z.object({
  type: z.literal('skill_listing'),
  names: z.array(z.string()),
  isInitial: z.boolean(),
  content: z.string().optional(),
});
const toolsSchema = z.object({
  type: z.literal('deferred_tools_delta'),
  addedNames: z.array(z.string()),
  removedNames: z.array(z.string()),
});

export interface ClaudeRecord {
  /** When the conversation was last given its whole list, in ms. Null before its first message. */
  givenAt: number | null;
  skills: Set<string>;
  /** What each skill was said to be for */
  about: Map<string, string>;
  /** Every tool of a server it was told about and not told has gone */
  tools: Set<string>;
}

export function emptyRecord(): ClaudeRecord {
  return { givenAt: null, skills: new Set(), about: new Map(), tools: new Set() };
}

/** The words in a line that make it worth reading. The rest of a record is never parsed. */
const TELLING = ['"skill_listing"', '"deferred_tools_delta"', '"compact_boundary"'];
const ABOUT_MAX = 400;

function noteAbout(record: ClaudeRecord, names: ReadonlyArray<string>, content: string): void {
  const lines = content.split('\n');
  const wanted = new Set(names);
  for (const line of lines) {
    const match = /^- (?<name>\S+?): (?<about>.+)$/.exec(line);
    const name = match?.groups?.['name'];
    const about = match?.groups?.['about'];
    if (name !== undefined && about !== undefined && wanted.has(name)) {
      record.about.set(name, about.slice(0, ABOUT_MAX));
    }
  }
}

/** Takes one line of a record into account. */
export function readRecordLine(record: ClaudeRecord, line: string): void {
  if (!TELLING.some((word) => line.includes(word))) {
    return;
  }
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return;
  }
  const entry = lineSchema.safeParse(value);
  // An agent the conversation started has its own list, which is not this one's.
  if (!entry.success || entry.data.isSidechain === true) {
    return;
  }
  // Compacting starts the list of tools over: it is told again from nothing.
  if (entry.data.type === 'system' && entry.data.subtype === 'compact_boundary') {
    record.tools.clear();
    return;
  }
  // A line can also quote these words, in something a tool printed.
  if (entry.data.type !== 'attachment') {
    return;
  }
  const listing = listingSchema.safeParse(entry.data.attachment);
  if (listing.success) {
    const { names, isInitial, content } = listing.data;
    if (isInitial) {
      record.skills.clear();
      record.about.clear();
      const at = Date.parse(entry.data.timestamp ?? '');
      record.givenAt = Number.isNaN(at) ? null : at;
    }
    for (const name of names) {
      record.skills.add(name);
    }
    noteAbout(record, names, content ?? '');
    return;
  }
  const tools = toolsSchema.safeParse(entry.data.attachment);
  if (tools.success) {
    for (const name of tools.data.removedNames) {
      record.tools.delete(name);
    }
    for (const name of tools.data.addedNames) {
      if (serverOfTool(name) !== null) {
        record.tools.add(name);
      }
    }
  }
}

/** `claudeFolder` is where Claude Code keeps its data. */
export function createRecordReader(claudeFolder: string): RecordReader<ClaudeRecord> {
  return followRecords({
    find: async (conversation) => {
      const projects = join(claudeFolder, 'projects');
      const folders = await readdir(projects).catch(() => []);
      for (const folder of folders) {
        const path = join(projects, folder, `${conversation}.jsonl`);
        const found = await stat(path).catch(() => null);
        if (found?.isFile() === true) {
          return path;
        }
      }
      return null;
    },
    empty: emptyRecord,
    readLine: readRecordLine,
  });
}
