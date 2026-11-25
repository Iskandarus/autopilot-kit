// Reads an interactive session's transcripts as they grow: where they are, their sizes, the Lead's closing line, the end of that turn, a plan limit hit, a cost-state after the last turn and the loss of Remote Control.

import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { projectName } from '../../analyze/read/folders.mjs';
import { limitHit } from './limits.mjs';
import { closingLine } from './run.mjs';

const TURN_ENDS = ['turn_duration', 'stop_hook_summary'];
const TURN_ENTRIES = ['assistant', 'user'];
const REMOTE_CONTROL_LOST = '(code 4090)';

export function transcriptsOf(mainFolder, id, home = homedir()) {
  const folder = join(home, '.claude', 'projects', projectName(mainFolder));
  return { main: join(folder, `${id}.jsonl`), agents: join(folder, id, 'subagents') };
}

function agentFiles(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => /^agent-.*\.jsonl$/.test(name)).sort().map((name) => join(folder, name));
}

function sizeOf(path) {
  try {
    return statSync(path).size;
  } catch {
    return null;
  }
}

export const sizesOf = ({ main, agents }) => [main, ...agentFiles(agents)].map((path) => `${path}=${sizeOf(path)}`).join('\n');

function parsed(line) {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
}

function tailOf(path) {
  const decoder = new StringDecoder('utf8');
  let offset = 0;
  let pending = '';
  return () => {
    const size = sizeOf(path) ?? 0;
    if (size <= offset) return [];
    const buffer = Buffer.alloc(size - offset);
    const handle = openSync(path, 'r');
    try {
      readSync(handle, buffer, 0, buffer.length, offset);
    } finally {
      closeSync(handle);
    }
    offset = size;
    const lines = `${pending}${decoder.write(buffer)}`.split('\n');
    pending = lines.pop();
    return lines.filter((line) => line.trim()).flatMap(parsed);
  };
}

const leadMessage = (entry) => entry?.type === 'assistant' && !entry.isSidechain;

const textOf = (entry) => (Array.isArray(entry.message?.content) ? entry.message.content.filter((block) => block?.type === 'text').map((block) => block.text).join('\n') : '');

const turnEnd = (entry) => entry?.type === 'system' && TURN_ENDS.includes(entry.subtype);

function noteEnd(state, entry) {
  if (entry?.type === 'cost-state') state.costStateAfterTurn = true;
  else if (TURN_ENTRIES.includes(entry?.type) || turnEnd(entry)) state.costStateAfterTurn = false;
  if (entry?.type === 'system' && entry.subtype === 'informational' && String(entry.content).includes(REMOTE_CONTROL_LOST)) state.remoteControlLost = true;
}

function note(state, entry) {
  noteEnd(state, entry);
  if (leadMessage(entry)) {
    state.apiError = entry.isApiErrorMessage === true ? entry : null;
    const text = textOf(entry);
    const closing = closingLine(text);
    if (closing && entry.message?.stop_reason === 'end_turn') Object.assign(state, { closing, turnEnded: false });
    else if (!closing && text.trim()) Object.assign(state, { closing: null, turnEnded: false });
  } else if (turnEnd(entry) && state.closing) {
    state.turnEnded = true;
  }
}

export function leadReader(path) {
  const next = tailOf(path);
  const state = { closing: null, turnEnded: false, apiError: null, costStateAfterTurn: false, remoteControlLost: false };
  return () => {
    for (const entry of next()) note(state, entry);
    return state;
  };
}

export function limitHitOf({ apiError }) {
  return apiError ? limitHit(apiError.apiErrorParams?.rate_limit_info, { api_error_status: apiError.apiErrorStatus }) : null;
}
