// What the sessions of a run used, read from their transcripts and those of their subagents.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLAIN_ID, transcriptsFolder } from '../folders.mjs';
import { readSubagents, readTranscript } from './read.mjs';

function timestampOf(line) {
  try {
    return JSON.parse(line)?.timestamp;
  } catch {
    return undefined;
  }
}

function transcriptTimes(folder, session) {
  const file = join(folder, `${session}.jsonl`);
  if (!PLAIN_ID.test(session) || !existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').map(timestampOf);
}

export function usage({ mainFolder, sessions, folder = transcriptsFolder(mainFolder) }) {
  const leads = [];
  const subagents = [];
  const missing = [];
  for (const session of sessions) {
    const file = join(folder, `${session}.jsonl`);
    if (existsSync(file)) leads.push({ ...readTranscript(file), session });
    else missing.push(session);
    subagents.push(...readSubagents(join(folder, session)).map((agent) => ({ ...agent, session })));
  }
  return { known: true, leads, subagents, missing, times: (session) => transcriptTimes(folder, session) };
}
