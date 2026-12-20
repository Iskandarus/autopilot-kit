// One session of the relay: its prompt, its header, the session headless or in a window, its footer, its log line, the report and the cleanup.

import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../../config/active.mjs';
import { mergedConfiguration } from '../../entry/notice/lifted-bans.mjs';
import { SETTINGS, buildSettings } from '../../host/settings.mjs';
import { reportAndClear } from '../../run/clear/cleanup.mjs';
import { nextStep } from '../feed/printer.mjs';
import { handedOverBy } from '../../run/handoff/handed.mjs';
import { noteMissingHandoff } from '../../run/handoff/missing.mjs';
import { newestEventId } from '../owner.mjs';
import { recoverPrompt, recoverStep } from '../../run/in-flight/recover.mjs';
import { startJournal } from '../../run/journal.mjs';
import { RELAY_ENV } from '../../run/launch.mjs';
import { track } from '../stop/signals.mjs';
import { modelNote } from './model.mjs';
import { runInteractiveSession, windowName } from './interactive.mjs';
import { continuePrompt, runSession, startPrompt, stopTree } from './run.mjs';

const HALTED = { halted: true };

export const BUILT_SETTINGS = 'relay-settings.json';

/** The path `--settings` names for the next session. */
function sessionSettings({ root, stateDir }) {
  return buildSettings({ merged: mergedConfiguration(root), built: join(stateDir, BUILT_SETTINGS), variables: [config().service.tokenVariable] }).path ?? SETTINGS;
}

function promptFor(context, previous, journal) {
  if (!previous) return { kind: 'start', text: startPrompt(context.batch) };
  if (!previous.cut) return { kind: 'continue', text: continuePrompt(context.batch, journal) };
  const { tasks } = recoverStep(context);
  return { kind: 'recover', text: recoverPrompt({ batch: context.batch, journal, why: previous.why, tasks: tasks ?? [] }) };
}

function runOne(context, { number, id, prompt, feed }) {
  const idleMs = context.sessionTimeoutMinutes * 60 * 1000;
  const relayEnv = { AUTOPILOT_STALL_MINUTES: String(context.stallMinutes), [RELAY_ENV]: String(process.pid) };
  const settings = sessionSettings(context);
  if (!context.interactive) {
    const onSpawn = (child) => track(context, id, { end: async () => { if (child.exitCode === null && child.signalCode === null) stopTree(child); } });
    return runSession({ root: context.root, claude: context.claude, idleMs, clock: context.sessionClock, env: relayEnv, onEvent: feed.event, onSpawn, model: context.leadModel, settings }, id, prompt.text);
  }
  const name = windowName({ number, kind: prompt.kind, id });
  return runInteractiveSession({ root: context.root, name, host: context.window, clock: context.sessionClock, idleMs, env: { ...context.env, ...relayEnv }, model: context.leadModel, settings, log: context.log }, id, prompt.text);
}

export async function playSession(context, { number, previous, feed, maskSecrets }) {
  const journal = startJournal(context.root);
  const prompt = promptFor(context, previous, journal);
  const seen = await newestEventId(context.service);
  if (context.halted) return HALTED;
  const started = context.now();
  const id = context.newId();
  feed.header({ number, id, batch: context.batch, kind: prompt.kind, model: context.leadModel });
  if (context.leadModel) appendFileSync(journal, modelNote(id, context.leadModel));
  const session = await runOne(context, { number, id, prompt, feed });
  context.running = null;
  context.lastCut = session.cut ? session.why : null;
  if (context.halted) return HALTED;
  const minutes = Math.round((context.now() - started) / 60000);
  feed.footer({ number, minutes, status: session.closing?.status ?? 'none', next: nextStep(session) });
  const handedOver = handedOverBy(journal, session.id, session.closing);
  context.log({ event: 'session', session: session.id, code: session.code, closing: session.closing, handedOver, cut: typeof session.why === 'string' ? maskSecrets(session.why) : session.why, limitHit: session.limitHit, window: session.window, minutes });
  if (!session.cut) noteMissingHandoff(journal, session.id, session.closing);
  const cleared = await reportAndClear(context, journal, session.id, new Date(started).toISOString());
  return { journal, session, seen, handedOver, cleared };
}
