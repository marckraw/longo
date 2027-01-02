// Follows the records agents keep of their conversations. A record is a file of
// lines that only grows, so each time only what was added since the last is
// read. What a line means is each agent's own, and is not known here.

import { open, stat } from 'node:fs/promises';

export interface RecordKind<Told> {
  /** Where the record of a conversation is, or null if there is none yet */
  find: (conversation: string) => Promise<string | null>;
  /** What is known before the first line */
  empty: () => Told;
  /** Takes one line into account */
  readLine: (told: Told, line: string) => void;
}

interface Reading<Told> {
  told: Told;
  /** How far into the file has been read: always the start of a line */
  offset: number;
}

export interface RecordReader<Told> {
  /** What a conversation was given, or null if its record cannot be found or says nothing yet */
  read: (conversation: string) => Promise<Told | null>;
}

const CHUNK = 1 << 20;
const NEWLINE = 10;

/** Reads the whole lines that were added to a file since `offset`. */
async function readAdded<Told>(
  path: string,
  reading: Reading<Told>,
  readLine: (told: Told, line: string) => void,
): Promise<void> {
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
        readLine(reading.told, data.toString('utf8', start, end));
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

export function followRecords<Told extends { givenAt: number | null }>(
  kind: RecordKind<Told>,
): RecordReader<Told> {
  const readings = new Map<string, Reading<Told>>();
  const paths = new Map<string, string>();

  const find = async (conversation: string): Promise<string | null> => {
    const path = paths.get(conversation) ?? (await kind.find(conversation));
    if (path !== null) {
      paths.set(conversation, path);
    }
    return path;
  };

  // One read at a time, or two would take the same lines into account.
  let turn: Promise<unknown> = Promise.resolve();
  const readOne = async (conversation: string): Promise<Told | null> => {
    const path = await find(conversation);
    if (path === null) {
      return null;
    }
    const size = (await stat(path)).size;
    let reading = readings.get(conversation);
    if (!reading || size < reading.offset) {
      reading = { told: kind.empty(), offset: 0 };
      readings.set(conversation, reading);
    }
    if (size > reading.offset) {
      await readAdded(path, reading, kind.readLine);
    }
    return reading.told.givenAt === null ? null : reading.told;
  };

  return {
    read: (conversation) => {
      const result = turn.then(() => readOne(conversation));
      turn = result.catch(() => undefined);
      return result;
    },
  };
}
