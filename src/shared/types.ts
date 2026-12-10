// The words here follow GLOSSARY.md: a session is one running terminal, a group
// is a named set of sessions and nothing more.

import type { z } from 'zod';
import type { deletedGroupSchema, groupSchema, sessionInfoSchema } from './schemas.ts';

export type SessionId = string;
export type GroupId = string;

export type SessionInfo = z.infer<typeof sessionInfoSchema>;
export type Group = z.infer<typeof groupSchema>;
export type DeletedGroup = z.infer<typeof deletedGroupSchema>;

export type Appearance = 'light' | 'dark';
