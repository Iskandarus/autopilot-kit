// The relay run with its output captured: the feed and the JSON event lines land in one list of lines, the terminal is whatever the test says.

import '../../support/sandbox.mjs';
import { closing, relayHarness, until } from '../support.mjs';

export { closing };

export const lead = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
export const call = (name, input, extra = {}, id = 'toolu_1') => ({ type: 'assistant', ...extra, message: { content: [{ type: 'tool_use', id, name, input }] } });
export const finished = (summary, status = 'completed', toolUseId = 'toolu_1') => ({ type: 'system', subtype: 'task_notification', task_id: 'a1', tool_use_id: toolUseId, status, summary });

const MINUTES_PER_CALL = 7;

export async function runFeed({ sessions, ids, options = {}, terminal = {}, env = {}, endWith = null }) {
  const harness = await relayHarness({ sessions, ids });
  const written = [];
  const out = { write: (text) => { written.push(text); }, isTTY: false, columns: undefined, ...terminal };
  let at = new Date('2026-10-18T12:00:00.000Z').getTime();
  const finishedRun = harness.start({
    out,
    env,
    now: () => { at += MINUTES_PER_CALL * 60 * 1000; return at; },
    log: (entry) => { written.push(`${JSON.stringify(entry)}\n`); },
    ...options,
  });
  if (endWith) {
    await until(() => harness.counter.polls === 1, 'the relay to wait for the owner');
    harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  }
  const code = await finishedRun;
  const text = written.join('');
  return { harness, code, text, lines: text.split('\n').filter((line) => line !== '') };
}

export const closeHarness = (run) => run?.harness.service.close();
