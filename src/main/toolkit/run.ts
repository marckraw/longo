// Runs an agent's program to ask it something, and makes sure it ends: whatever
// it started goes with it, and one that never answers is given up on.

import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { z } from 'zod';
import type { Env } from './shell-env.ts';

export interface Asking {
  program: string;
  args: Array<string>;
  folder: string;
  env: Env;
  giveUpMs: number;
}

const OUTPUT_MAX = 64_000_000;
const running = new Set<ChildProcessWithoutNullStreams>();

/** Ends a program and everything it started. */
function end(child: ChildProcessWithoutNullStreams, signal: NodeJS.Signals): void {
  if (child.pid === undefined) {
    return;
  }
  try {
    // It leads its own group, so this reaches the servers it started too.
    process.kill(-child.pid, signal);
  } catch {
    // Already gone.
  }
}

/** Ends every program that is still being asked, as the app quits. */
export function endAllAsking(): void {
  for (const child of running) {
    end(child, 'SIGKILL');
  }
}

function start(asking: Asking): ChildProcessWithoutNullStreams {
  const child = spawn(asking.program, asking.args, {
    cwd: asking.folder,
    env: asking.env,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  running.add(child);
  child.on('close', () => running.delete(child));
  child.on('error', () => running.delete(child));
  // A program that leaves before it has read everything closes its end. That is its answer's business.
  child.stdin.on('error', () => undefined);
  return child;
}

/**
 * Runs a program and resolves with what it printed. `converse` gets to write to
 * it; with none its input is closed at once.
 */
export async function ask(
  asking: Asking,
  converse?: (write: (text: string) => void, close: () => void) => void,
): Promise<string> {
  const child = start(asking);
  return new Promise((resolve, reject) => {
    const out: Array<Buffer> = [];
    let size = 0;
    let errors = '';
    const timer = setTimeout(() => {
      end(child, 'SIGKILL');
      reject(new Error(`It did not answer within ${Math.round(asking.giveUpMs / 1000)} seconds`));
    }, asking.giveUpMs);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > OUTPUT_MAX) {
        end(child, 'SIGKILL');
        return;
      }
      out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      errors = (errors + chunk.toString('utf8')).slice(-2000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      // Whatever it left running in its group goes too.
      end(child, 'SIGTERM');
      if (code === 0) {
        resolve(Buffer.concat(out).toString('utf8'));
      } else {
        const said = errors.trim().split('\n').at(-1) ?? '';
        reject(new Error(said === '' ? `It ended with an error (${code ?? 'stopped'})` : said));
      }
    });
    if (converse) {
      converse(
        (text) => child.stdin.write(text),
        () => child.stdin.end(),
      );
    } else {
      child.stdin.end();
    }
  });
}

/** One line from a program that answers requests: an answer has an id, an announcement a method. */
const messageSchema = z.object({
  id: z.number().optional(),
  method: z.string().optional(),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
});
type Message = z.infer<typeof messageSchema>;

/** What the requests longo makes can carry. */
export interface RequestParams {
  clientInfo?: { name: string; title: string; version: string };
  cwds?: Array<string>;
  forceReload?: boolean;
  cursor?: string;
}

interface Request {
  id?: number;
  method: string;
  params?: RequestParams;
}

function readMessage(line: string): Message | null {
  try {
    return messageSchema.parse(JSON.parse(line));
  } catch {
    // Not one of its messages, or one with an id longo never gave: nothing that was asked for.
    return null;
  }
}

export interface Conversation {
  /** Sends a request and resolves with its result, if that has the shape of `schema` */
  request: <Schema extends z.ZodType>(
    schema: Schema,
    method: string,
    params: RequestParams,
  ) => Promise<z.infer<Schema>>;
  notify: (method: string) => void;
  /** Resolves true when the program has said `method`, or false after `waitMs` */
  heard: (method: string, waitMs: number) => Promise<boolean>;
}

/** Runs a program that answers requests, one JSON message a line, and ends it once `talk` is done. */
export async function talkTo<Result>(
  asking: Asking,
  talk: (conversation: Conversation) => Promise<Result>,
): Promise<Result> {
  const child = start(asking);
  const waiting = new Map<number, (message: Message) => void>();
  const said = new Set<string>();
  const listeners = new Map<string, () => void>();
  let next = 1;
  let rest = '';

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('{')) {
        continue;
      }
      const message = readMessage(line);
      if (!message) {
        continue;
      }
      const { id, method } = message;
      if (method !== undefined) {
        said.add(method);
        listeners.get(method)?.();
      } else if (id !== undefined) {
        waiting.get(id)?.(message);
        waiting.delete(id);
      }
    }
  });

  const failure = new Promise<never>((_resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(new Error(`It did not answer within ${Math.round(asking.giveUpMs / 1000)} seconds`)),
      asking.giveUpMs,
    );
    child.on('error', reject);
    child.on('close', () => {
      clearTimeout(timer);
      reject(new Error('It ended before it had answered'));
    });
  });

  const send = (message: Request): void => {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  };
  const conversation: Conversation = {
    request: async (schema, method, params) => {
      const answer = await new Promise<Message>((resolve) => {
        const id = next++;
        waiting.set(id, resolve);
        send({ id, method, params });
      });
      if (answer.error !== undefined) {
        throw new Error(`It refused ${method}`);
      }
      return schema.parse(answer.result);
    },
    notify: (method) => send({ method }),
    heard: (method, waitMs) =>
      new Promise((resolve) => {
        if (said.has(method)) {
          resolve(true);
          return;
        }
        const timer = setTimeout(() => resolve(false), waitMs);
        listeners.set(method, () => {
          clearTimeout(timer);
          resolve(true);
        });
      }),
  };
  try {
    return await Promise.race([talk(conversation), failure]);
  } finally {
    end(child, 'SIGKILL');
  }
}
