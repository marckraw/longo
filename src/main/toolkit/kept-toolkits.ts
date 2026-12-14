// What is kept of the agents' answers between runs of the app, so that a
// toolkit shows at once. It is one small file and not part of the database:
// losing it costs nothing but asking again.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { Answer, Place, ToolkitAgent } from '@shared/toolkit.ts';
import { answerSchema, placeSchema, skillSchema } from '@shared/toolkit-schemas.ts';

const keptSchema = z.object({
  version: z.literal(1),
  answers: z.array(answerSchema),
  /**
   * The skills and servers Claude's answer leaves out but its conversations are
   * given, learned from the last conversation that began while the answer was current.
   * Null until there has been one.
   */
  claudeExtra: z.object({ skills: z.array(skillSchema), servers: z.array(z.string()) }).nullable(),
  /** Where each skill Claude has ever answered with came from */
  claudePlaces: z.record(z.string(), z.object({ place: placeSchema, from: z.string().nullable() })),
});
type Kept = z.infer<typeof keptSchema>;
export type ClaudeExtra = NonNullable<Kept['claudeExtra']>;

/** Answers about more folders than this are not kept: the oldest go first. */
const ANSWERS_MAX = 150;

export interface KeptToolkits {
  answer: (agent: ToolkitAgent, folder: string) => Answer | null;
  keep: (answer: Answer) => void;
  /** What Claude's conversations get besides its answer, or null while that is not known */
  extra: () => ClaudeExtra | null;
  learnExtra: (extra: ClaudeExtra) => void;
  placeOf: (name: string) => { place: Place; from: string | null } | null;
  /** Resolves once everything kept so far is on disk */
  saved: () => Promise<void>;
}

const EMPTY: Kept = { version: 1, answers: [], claudeExtra: null, claudePlaces: {} };

async function load(path: string): Promise<Kept> {
  try {
    return keptSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch {
    // Not there yet, or from a version that kept something else. Asking again fills it.
    return structuredClone(EMPTY);
  }
}

export async function openKeptToolkits(
  path: string,
  onError: (error: unknown) => void,
): Promise<KeptToolkits> {
  const kept = await load(path);
  const places = new Map(Object.entries(kept.claudePlaces));
  let writing: Promise<void> = Promise.resolve();

  const save = (): void => {
    writing = writing
      .then(async () => {
        kept.claudePlaces = Object.fromEntries(places);
        await mkdir(dirname(path), { recursive: true });
        // Written beside and moved into place, so a crash never leaves half a file.
        await writeFile(`${path}.new`, JSON.stringify(kept), { mode: 0o600 });
        await rename(`${path}.new`, path);
      })
      .catch(onError);
  };

  return {
    answer: (agent, folder) =>
      kept.answers.find((answer) => answer.agent === agent && answer.folder === folder) ?? null,
    keep: (answer) => {
      kept.answers = [
        answer,
        ...kept.answers.filter(
          (other) => other.agent !== answer.agent || other.folder !== answer.folder,
        ),
      ].slice(0, ANSWERS_MAX);
      if (answer.agent === 'claude') {
        for (const { name, place, from } of answer.skills) {
          places.set(name, { place, from });
        }
      }
      save();
    },
    extra: () => kept.claudeExtra,
    learnExtra: (extra) => {
      if (JSON.stringify(extra) !== JSON.stringify(kept.claudeExtra)) {
        kept.claudeExtra = extra;
        save();
      }
    },
    placeOf: (name) => places.get(name) ?? null,
    saved: () => writing,
  };
}
