// What the relay does when its terminal sends Ctrl+C or Ctrl+Break or closes: the stop mark, the end of the running session, the lock released, then one notice.

import { RELAY, releaseLock } from '../../service/lock.mjs';
import { text } from '../../service/texts.mjs';
import { within } from '../window/host.mjs';
import { leaveMarker, readMarker, RESUME_COMMAND } from './marker.mjs';
import { logUnmarkedStop } from './unmarked.mjs';

export const HOLDING = ['SIGINT', 'SIGBREAK'];
export const SIGNALS = [...HOLDING, 'SIGHUP'];
export const NOTICE_WAIT_MS = 3000;

export const stoppedWith = (signal) => `it was stopped with the relay (${signal})`;

export function track(context, id, session) {
  let ending = null;
  const tracked = { ...session, id, end: (options) => { ending ??= session.end(options); return ending; } };
  context.running = tracked;
  return tracked;
}

export const trackedHost = (host, context) => ({ open: (spec) => track(context, spec.id, host.open(spec)) });

function markOf(context, signal, running) {
  const cut = running ? stoppedWith(signal) : context.lastCut ?? null;
  const mark = { reason: `the relay's terminal sent ${signal}`, at: new Date(context.now()).toISOString(), told: false };
  if (HOLDING.includes(signal)) return { ...mark, cut: cut ?? readMarker(context.stateDir)?.cut ?? null };
  return cut ? { ...mark, cut, hold: false } : null;
}

function noticeOf(signal, running) {
  const session = running ? text('relaySignalSessionClosed') : '';
  if (HOLDING.includes(signal)) return text('relayStoppedBySignal', { signal, session, command: RESUME_COMMAND });
  return text('relayTerminalClosed', { signal, session });
}

async function stopWith(context, signal) {
  const { running } = context;
  context.log({ event: 'signal', signal, ...(running ? { session: running.id } : {}) });
  const mark = markOf(context, signal, running);
  if (mark) leaveMarker(context.stateDir, mark);
  else logUnmarkedStop(context, `the relay's terminal sent ${signal}`);
  if (running) await running.end({ exitWaitMs: 0 }).catch(() => null);
  releaseLock(context.stateDir, RELAY);
  await within(context.service.notify(noticeOf(signal, running)).catch(() => null), NOTICE_WAIT_MS);
}

export function stopOnSignals(context) {
  let settle = null;
  const stopped = new Promise((resolve) => { settle = resolve; });
  const handlers = SIGNALS.map((signal) => [signal, () => {
    if (context.halted) return;
    context.halted = signal;
    stopWith(context, signal).then(() => settle(0), () => settle(0));
  }]);
  for (const [signal, handler] of handlers) context.signals.on(signal, handler);
  return { stopped, dispose: () => { for (const [signal, handler] of handlers) context.signals.off(signal, handler); } };
}
