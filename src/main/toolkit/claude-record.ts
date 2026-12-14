// Reads, from a conversation's own record, which skills and servers it was
// really given. Claude Code writes that down as it tells the model, so this is
// what happened, not what should have. It is tied to how Claude Code works
// today (version 2.1, December 2026).

import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { serverOfTool } from './read-claude.ts';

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

interface Reading {
  record: ClaudeRecord;
  /** How far into the file has been read: always the start of a line */
  offset: number;
}

export interface RecordReader {
  /** What a conversation was given, or null if its record cannot be found or says nothing yet */
  read: (conversation: string) => Promise<ClaudeRecord | null>;
}

const CHUNK = 1 << 20;
const NEWLINE = 10;

/** Reads the whole lines that were added to a file since `offset`. */
async function readAdded(path: string, reading: Reading): Promise<void> {
  const file = await open(path, 'r');
  try {
    let rest: Buffer = Buffer.alloc(0);
    let at = reading.offset;
    const chunk = Buffer.alloc(CHUNK);
    for (;;) {
      const { bytesRead } = await file.read(chunk, 0, CHUNK, at);
      if (bytesRead === 0) {
        break;
      }
      at += bytesRead;
      const data = Buffer.concat([rest, chunk.subarray(0, bytesRead)]);
      let start = 0;
      for (let end = data.indexOf(NEWLINE); end !== -1; end = data.indexOf(NEWLINE, start)) {
        readRecordLine(reading.record, data.toString('utf8', start, end));
        start = end + 1;
      }
      rest = data.subarray(start);
      // A line still being written is read next time, once it is whole.
      reading.offset = at - rest.length;
    }
  } finally {
    await file.close();
  }
}

/**
 * `claudeFolder` is where Claude Code keeps its data. A record only grows, so
 * each time only what was added since the last is read.
 */
export function createRecordReader(claudeFolder: string): RecordReader {
  const readings = new Map<string, Reading>();
  const paths = new Map<string, string>();

  const find = async (conversation: string): Promise<string | null> => {
    const known = paths.get(conversation);
    if (known !== undefined) {
      return known;
    }
    const projects = join(claudeFolder, 'projects');
    const folders = await readdir(projects).catch(() => []);
    for (const folder of folders) {
      const path = join(projects, folder, `${conversation}.jsonl`);
      const found = await stat(path).catch(() => null);
      if (found?.isFile() === true) {
        paths.set(conversation, path);
        return path;
      }
    }
    return null;
  };

  // One read at a time, or two would take the same lines into account.
  let turn: Promise<unknown> = Promise.resolve();
  const readOne = async (conversation: string): Promise<ClaudeRecord | null> => {
    const path = await find(conversation);
    if (path === null) {
      return null;
    }
    const size = (await stat(path)).size;
    let reading = readings.get(conversation);
    if (!reading || size < reading.offset) {
      reading = { record: emptyRecord(), offset: 0 };
      readings.set(conversation, reading);
    }
    if (size > reading.offset) {
      await readAdded(path, reading);
    }
    return reading.record.givenAt === null ? null : reading.record;
  };

  return {
    read: (conversation) => {
      const result = turn.then(() => readOne(conversation));
      turn = result.catch(() => undefined);
      return result;
    },
  };
}
