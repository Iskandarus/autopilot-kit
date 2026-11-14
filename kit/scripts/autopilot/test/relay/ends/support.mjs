// The entries an interactive session writes at its end, as the spike recorded them, and a relay of fake windows whose log and notices the ends cases read.

import { readFileSync } from 'node:fs';
import { text } from '../../../service/texts.mjs';
import { promptFileOf } from '../../../relay/session/prompt.mjs';
import { relayHarness } from '../support.mjs';
import { MINUTE, SECOND, closingText, lead, turnEnd, typed } from '../interactive/fake-window.mjs';

export const IDS = ['a1a1a1a1-1111-4111-8111-111111111111', 'b2b2b2b2-2222-4222-8222-222222222222', 'c3c3c3c3-3333-4333-8333-333333333333', 'd4d4d4d4-4444-4444-8444-444444444444', 'e5e5e5e5-5555-4555-8555-555555555555'];

export const costState = () => ({ type: 'cost-state', totalCostUSD: 0 });
export const lastPrompt = () => ({ type: 'last-prompt', lastPrompt: 'the prompt' });
export const bridgeSession = () => ({ type: 'bridge-session' });
export const fileHistory = () => ({ type: 'file-history-snapshot' });
export const interrupted = () => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } });
export const archived = () => ({ type: 'system', subtype: 'informational', level: 'warning', content: 'Remote Control disconnected - this session was ended or archived from another device or app (code 4090)' });

export const waitingTurn = () => [lead('Waiting for the agent.'), turnEnd('stop_hook_summary'), turnEnd()];

export const closedByHand = (why) => text('relaySessionClosedByHand', { why });

export function exitsWith(code, tail, { at = MINUTE } = {}) {
  return {
    writes: [{ at: 0, entries: [typed('/autopilot batch=3 start'), lead('Working on the batch now.', 'tool_use')] }, { at, entries: [...waitingTurn(), ...tail] }],
    exit: { at: at + SECOND, code },
  };
}

export const stoppedAtOpen = (current) => ({
  writes: [{ at: 0, entries: [typed('recover'), lead(closingText('stopped', 0)), turnEnd()] }],
  onOpen: () => current().service.addEvent('stop', { data: { mode: 'graceful' } }),
});

export async function endsRelay(windows, options = {}) {
  let harness = null;
  const plans = windows.map((plan) => (typeof plan === 'function' ? plan(() => harness) : plan));
  harness = await relayHarness({ ids: IDS, windows: plans });
  const logged = [];
  const log = (entry) => {
    logged.push(entry);
    harness.order.push(entry.session ? `${entry.event} ${entry.session}` : entry.event);
  };
  const printed = [];
  const out = { isTTY: false, write: (chunk) => { printed.push(...chunk.split('\n').filter(Boolean)); } };
  return { harness, logged, printed, start: (more = {}) => harness.start({ log, out, ...options, ...more }) };
}

export const sessionLine = (logged, id) => logged.find((entry) => entry.event === 'session' && entry.session === id);

export const notices = (harness) => harness.service.state.notices.map((notice) => notice.text);

export const promptOf = (harness, id) => readFileSync(promptFileOf(harness.runs, id), 'utf8');
