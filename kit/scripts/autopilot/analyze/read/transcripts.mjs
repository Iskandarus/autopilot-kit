// Reads Claude Code transcripts: usage and context per message id, the requests spent only on the run journal, the interruptions of the user, the agents that woke it and the first prompt of a file, and each subagent's type and description.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { journalOnly } from './bookkeeping.mjs';
import { usageContext } from '../../runtime/claude-code/context.mjs';

const INTERRUPTED = '[Request interrupted';
const SYNTHETIC_MODEL = '<synthetic>';
const MODEL_SUFFIX = /\[[^\]]*\]$/;
const WAKING = [
  { kind: 'task-notification', opening: '<task-notification>', ids: /<task-id>([^<]+)<\/task-id>/g },
  { kind: 'peer', opening: 'Another Claude session sent a message', ids: /<agent-message from="([^"]+)">/g },
];

export const normalFolder = (folder) => folder.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();

function cacheWrites(usage) {
  const total = usage.cache_creation_input_tokens ?? 0;
  const split = usage.cache_creation;
  if (!split) return { cacheWrite5m: total, cacheWrite1h: 0 };
  const cacheWrite1h = split.ephemeral_1h_input_tokens ?? 0;
  return { cacheWrite5m: split.ephemeral_5m_input_tokens ?? Math.max(total - cacheWrite1h, 0), cacheWrite1h };
}

function textOf(content) {
  if (typeof content === 'string') return [content];
  return Array.isArray(content) ? content.filter((block) => block?.type === 'text').map((block) => block.text ?? '') : [];
}

function wakersOf(entry, texts) {
  return WAKING.flatMap(({ kind, opening, ids }) => {
    const own = entry.origin?.kind === kind ? texts : texts.filter((text) => text.trimStart().startsWith(opening));
    if (own.length === 0) return [];
    const found = [...own.join('\n').matchAll(ids)].map((match) => match[1]);
    return found.length > 0 ? found : [''];
  });
}

export function readTranscript(path) {
  const messages = new Map();
  const calls = new Map();
  let interruptions = 0;
  let skippedLines = 0;
  let firstPrompt = null;
  const folders = {};
  const wakers = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      skippedLines += 1;
      continue;
    }
    if (typeof entry?.cwd === 'string' && entry.cwd !== '') {
      const folder = normalFolder(entry.cwd);
      folders[folder] = (folders[folder] ?? 0) + 1;
    }
    const message = entry?.message;
    if (entry?.type === 'user') {
      const texts = textOf(message?.content);
      if (firstPrompt === null && texts.length > 0) firstPrompt = texts.join('\n');
      if (texts.some((text) => text.startsWith(INTERRUPTED))) interruptions += 1;
      wakers.push(...wakersOf(entry, texts));
    } else if (entry?.type === 'assistant' && message?.usage && message.model !== SYNTHETIC_MODEL) {
      const usage = message.usage;
      const id = message.id ?? `line-${messages.size}`;
      const tools = (Array.isArray(message.content) ? message.content : []).filter((block) => block?.type === 'tool_use');
      calls.set(id, [...(calls.get(id) ?? []), ...tools]);
      messages.set(id, {
        model: (message.model ?? 'unknown').replace(MODEL_SUFFIX, ''),
        input: usage.input_tokens ?? 0,
        output: usage.output_tokens ?? 0,
        ...cacheWrites(usage),
        cacheRead: usage.cache_read_input_tokens ?? 0,
        context: usageContext(usage),
        sidechain: entry.isSidechain === true,
      });
    }
  }
  const bookkeeping = [...calls.values()].filter(journalOnly).length;
  return { messages: [...messages.values()], bookkeeping, interruptions, skippedLines, firstPrompt: firstPrompt ?? '', folders, wakers };
}

export function readSubagents(sessionFolder) {
  const folder = join(sessionFolder, 'subagents');
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => /^agent-.+\.jsonl$/.test(name))
    .sort()
    .map((name) => {
      const id = name.slice('agent-'.length, -'.jsonl'.length);
      const metaPath = join(folder, `agent-${id}.meta.json`);
      let meta = {};
      try {
        meta = JSON.parse(readFileSync(metaPath, 'utf8')) ?? {};
      } catch {
        meta = {};
      }
      const description = typeof meta.description === 'string' ? meta.description : '';
      return { id, role: meta.agentType || 'unknown', description, ...readTranscript(join(folder, name)) };
    });
}
