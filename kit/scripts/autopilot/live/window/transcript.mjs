// Reads an interactive session's transcript: where it is, the shapes of its entries, its gaps, its last entries and its closing line.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { closingLine } from '../../relay/session/run.mjs';

const KEPT_VALUES = new Set(['type', 'subtype', 'role', 'name', 'kind', 'promptSource', 'turnOrigin', 'stop_reason', 'isSidechain', 'isMeta', 'userType', 'entrypoint', 'level', 'operation', 'status']);
const PREVIEW = 160;
const MAX_DEPTH = 6;

export const projectFolder = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');

export const transcriptPath = (cwd, id, home = homedir()) => join(home, '.claude', 'projects', projectFolder(cwd), `${id}.jsonl`);

export function agentTranscripts(cwd, id, home = homedir()) {
  const folder = join(home, '.claude', 'projects', projectFolder(cwd), id, 'subagents');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((file) => /^agent-.*\.jsonl$/.test(file)).map((file) => join(folder, file));
}

export function readEntries(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter((line) => line.trim()).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

export function shapeOf(value, key = '', depth = 0) {
  if (Array.isArray(value)) return value.length === 0 ? [] : [shapeOf(value[0], key, depth + 1)];
  if (value && typeof value === 'object') {
    if (depth >= MAX_DEPTH) return 'object';
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shapeOf(v, k, depth + 1)]));
  }
  if (KEPT_VALUES.has(key) && (typeof value === 'string' || typeof value === 'boolean')) return value;
  return value === null ? 'null' : typeof value;
}

const blocksOf = (entry) => (Array.isArray(entry?.message?.content) ? entry.message.content : []);

export function kindOf(entry) {
  const blocks = blocksOf(entry);
  const block = blocks.find((b) => b?.type === 'tool_use') ?? blocks.find((b) => b?.type === 'tool_result') ?? blocks[0];
  const detail = block?.type === 'tool_use' ? `tool_use:${block.name}` : block?.type ?? (typeof entry?.message?.content === 'string' ? 'string' : '');
  return [entry?.type, entry?.subtype ?? entry?.attachment?.type, detail].filter(Boolean).join(':');
}

export function shapesByKind(entries) {
  const shapes = {};
  for (const entry of entries) shapes[kindOf(entry)] ??= shapeOf(entry);
  return shapes;
}

export function textOf(entry) {
  const content = entry?.message?.content;
  if (typeof content === 'string') return content;
  return blocksOf(entry).map((b) => b?.text ?? (typeof b?.content === 'string' ? b.content : '')).filter(Boolean).join('\n');
}

const at = (entry) => Date.parse(entry?.timestamp ?? '');

export function summary(entry) {
  return { at: entry?.timestamp ?? null, kind: kindOf(entry), sidechain: entry?.isSidechain ?? null, text: textOf(entry).replace(/\s+/g, ' ').slice(0, PREVIEW) };
}

export const lastEntries = (entries, count = 3) => entries.slice(-count).map(summary);

export function longestGap(entries) {
  const times = entries.map(at).filter(Number.isFinite);
  let longest = { ms: 0, from: null, to: null };
  for (let i = 1; i < times.length; i += 1) {
    const ms = times[i] - times[i - 1];
    if (ms > longest.ms) longest = { ms, from: new Date(times[i - 1]).toISOString(), to: new Date(times[i]).toISOString() };
  }
  return longest;
}

const mainAssistant = (entry) => entry?.type === 'assistant' && !entry.isSidechain;

export const closingEntry = (entries) => entries.findLast((entry) => mainAssistant(entry) && closingLine(textOf(entry))) ?? null;

export const repliedWith = (entries, word) => entries.find((entry) => mainAssistant(entry) && new RegExp(`\\b${word}\\b`).test(textOf(entry))) ?? null;
