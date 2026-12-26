// The context of the Lead's latest request, read from the end of its session's transcript, or why it could not be read.

import { closeSync, existsSync, fstatSync, openSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PLAIN_ID, projectsFolder } from './folders.mjs';

const CHUNK = 1 << 20;
const NEWLINE = 0x0a;
const SYNTHETIC_MODEL = '<synthetic>';
const CONTEXT_FIELDS = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];

export const NO_SESSION = 'no session id';
export const NO_TRANSCRIPT = 'no transcript';
export const NO_USAGE = 'no usage';

function* linesFromEnd(path) {
  const handle = openSync(path, 'r');
  try {
    let position = fstatSync(handle).size;
    let rest = Buffer.alloc(0);
    while (position > 0) {
      const length = Math.min(CHUNK, position);
      position -= length;
      const chunk = Buffer.alloc(length);
      readSync(handle, chunk, 0, length, position);
      const buffer = Buffer.concat([chunk, rest]);
      let end = buffer.length;
      while (end > 0) {
        const at = buffer.lastIndexOf(NEWLINE, end - 1);
        if (at < 0) break;
        yield buffer.toString('utf8', at + 1, end);
        end = at;
      }
      rest = buffer.subarray(0, end);
    }
    yield rest.toString('utf8');
  } finally {
    closeSync(handle);
  }
}

function parsed(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function usageContext(usage) {
  if (!Number.isFinite(usage?.input_tokens)) return null;
  return CONTEXT_FIELDS.reduce((sum, field) => sum + (Number.isFinite(usage[field]) ? usage[field] : 0), 0);
}

function contextOf(entry) {
  if (entry?.type !== 'assistant' || entry.isSidechain || entry.message?.model === SYNTHETIC_MODEL) return null;
  return usageContext(entry.message?.usage);
}

export function lastLeadContext(path) {
  for (const line of linesFromEnd(path)) {
    if (line.trim() === '') continue;
    const context = contextOf(parsed(line));
    if (context !== null) return context;
  }
  return null;
}

export function leadContext(mainFolder, session, home = homedir()) {
  if (!session || !PLAIN_ID.test(session)) return { context: null, fallback: NO_SESSION };
  const projects = projectsFolder(mainFolder, home);
  const path = projects ? join(projects, `${session}.jsonl`) : null;
  if (!path || !existsSync(path)) return { context: null, fallback: NO_TRANSCRIPT };
  let context;
  try {
    context = lastLeadContext(path);
  } catch {
    return { context: null, fallback: NO_TRANSCRIPT };
  }
  return context === null ? { context: null, fallback: NO_USAGE } : { context };
}
