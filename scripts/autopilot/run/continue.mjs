// The deterministic rule that says whether this session goes on to the next task or hands off.

import { config } from '../config/active.mjs';
import { mainFolderOf } from '../analyze/read/folders.mjs';
import { readEvents } from '../analyze/read/journal.mjs';
import { leadContext } from '../analyze/read/lead-context.mjs';
import { currentJournal, eventsPathOf } from './journal.mjs';

export const SESSION_TASK_LIMIT = 5;
export const DEFAULT_HANDOFF_TOKENS = 150000;
export const HANDOFF_TOKENS_ENV = 'AUTOPILOT_HANDOFF_TOKENS';

const NO_BOUND = ['', '0', 'all'];

function boundOf(text) {
  if (text === undefined || NO_BOUND.includes(text)) return null;
  const bound = Number(text);
  return Number.isInteger(bound) && bound > 0 ? bound : NaN;
}

function wholeNumber(text, name) {
  const value = Number(text);
  if (text === undefined || !Number.isInteger(value) || value < 0) throw new Error(`${name} takes a whole number from 0 up.`);
  return value;
}

export function handoffTokens(text = process.env[HANDOFF_TOKENS_ENV], configured = null) {
  if (configured != null) return { threshold: configured, source: 'config' };
  if (text === undefined) return { threshold: DEFAULT_HANDOFF_TOKENS, source: 'default' };
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value <= 0) throw new Error(`${HANDOFF_TOKENS_ENV} takes a whole number of tokens above 0, not "${text}".`);
  return { threshold: value, source: 'env' };
}

export function parseContinueArgs(args) {
  const named = new Map(args.map((arg) => {
    const [name, ...value] = arg.split('=');
    return [name, value.length > 0 ? value.join('=') : 'true'];
  }));
  const bound = boundOf(named.get('bound'));
  if (Number.isNaN(bound)) throw new Error('bound takes a whole number above 0, 0 or all.');
  return {
    begun: wholeNumber(named.get('begun'), 'begun'),
    next: wholeNumber(named.get('next') ?? '1', 'next'),
    bound,
    ownerAskedHandoff: named.get('ownerAskedHandoff') === 'true',
    checkpoint: named.get('checkpoint') === 'true',
  };
}

export function compactedThisSession(root) {
  const journal = currentJournal(root);
  if (!journal) return false;
  const { events } = readEvents(eventsPathOf(journal));
  const since = events.findLastIndex((event) => event.event === 'session_start');
  return events.slice(since + 1).some((event) => event.event === 'compaction');
}

export function decideContinue({ begun, next, compacted, bound, ownerAskedHandoff, checkpoint, context = null, threshold = DEFAULT_HANDOFF_TOKENS }) {
  const stop = (reason) => ({ continue: false, reason, ask: false });
  if (ownerAskedHandoff) return stop('owner');
  if (compacted) return stop('compaction');
  if (bound !== null && bound !== undefined && begun >= bound) return stop('bound');
  if (context !== null && context >= threshold) return stop('context');
  if (context === null && begun + next > SESSION_TASK_LIMIT) return stop('size');
  return { continue: true, reason: 'small', ask: checkpoint === true };
}

export async function continueStep({ root }, args) {
  const read = leadContext(mainFolderOf(root), process.env.CLAUDE_CODE_SESSION_ID);
  let input;
  let limit;
  try {
    input = parseContinueArgs(args);
  } catch (error) {
    return { ok: false, reason: `${error.message} Usage: continue begun=<n> [next=<n>] [bound=<n|all>] [ownerAskedHandoff] [checkpoint].`, ...read };
  }
  try {
    limit = handoffTokens(process.env[HANDOFF_TOKENS_ENV], config().handoffTokens);
  } catch (error) {
    return { ok: false, reason: error.message, ...read };
  }
  return { ok: true, ...decideContinue({ ...input, compacted: compactedThisSession(root), context: read.context, threshold: limit.threshold }), ...read, ...limit };
}
