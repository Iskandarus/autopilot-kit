#!/usr/bin/env node
// The owner's sitting for the interactive session spike, step by step, recorded to .scratch/spike/owner-<step>.json; usage in docs/workflow/autopilot/relay.md.

import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { SETTINGS } from '../relay/session/run.mjs';
import { READY_PROMPT, probeSettings } from './probe.mjs';
import { STEPS } from './guided-steps.mjs';
import { lastEntries, repliedWith, shapesByKind, summary } from './window/transcript.mjs';
import { base, claudeCommandLine, endSession, exitOf, observe, record, startSession, stateOf, waitFor } from './window/watch.mjs';

const READY_TIMEOUT_MS = 4 * 60 * 1000;
const SETTLE_MS = 10000;
const seconds = (ms) => Math.round(ms / 100) / 10;

const readyOf = (entries) => {
  const ready = repliedWith(entries, 'READY');
  return ready ? summary(ready) : null;
};

export function lineReader(input = process.stdin, output = process.stdout) {
  const lines = [];
  const waiting = [];
  let closed = false;
  const rl = createInterface({ input, terminal: false });
  rl.on('line', (line) => (waiting.length > 0 ? waiting.shift()(line) : lines.push(line)));
  rl.on('close', () => {
    closed = true;
    while (waiting.length > 0) waiting.shift()(null);
  });
  return (prompt) => {
    output.write(prompt);
    if (lines.length > 0) return Promise.resolve(lines.shift());
    if (closed) return Promise.resolve(null);
    return new Promise((resolve) => { waiting.push(resolve); });
  };
}

class Stopped extends Error {}

const settingsFor = (exact) => (exact ? SETTINGS : probeSettings('guided'));

export const LIVE = { startSession, observe, waitFor, endSession, exitOf, commandLines: claudeCommandLine, settingsFor, save: record };

export function guide({ ask, print = (text) => process.stdout.write(`${text}\n`), watch = LIVE }) {
  let session = null;
  let stopped = false;
  const ends = [];
  const answer = async (prompt) => {
    const line = await ask(prompt);
    if (line === null) throw new Stopped('the input ended');
    return line.trim();
  };

  async function open(name, exact) {
    if (session) await close();
    print(`\nOpening a window for the session "${name}" ...`);
    session = watch.startSession({ name, prompt: READY_PROMPT, settings: watch.settingsFor(exact) });
    return session;
  }

  function close() {
    const current = session;
    session = null;
    if (!current) return Promise.resolve(null);
    const ended = watch.endSession(current);
    ends.push(ended);
    return ended;
  }

  async function runStep(step) {
    if (stopped) throw new Stopped('the sitting was stopped');
    const current = step.session ? await open(step.session.name, step.session.exact) : session;
    if (step.session && !step.session.exact) {
      const ready = await watch.waitFor(current, (s) => repliedWith(s.entries, 'READY'), READY_TIMEOUT_MS);
      print(ready.met ? `The session answered READY after ${ready.sinceStart} s.` : 'The session did not answer READY within 4 minutes; follow the step anyway and say so in the note.');
    }
    const before = watch.observe(current);
    print(`\nStep ${step.id}: ${step.title}`);
    for (const line of step.lines) print(`  ${line}`);
    const askedAt = Date.now();
    const note = await answer(`  ${step.ask ?? 'Type a note (optional) and press Enter: '}`);
    const pressedAt = Date.now();
    const pressed = watch.observe(current);
    const settled = step.end ? await watch.waitFor(current, (s) => s.survivors.length === 0 && s.windows.length === 0, SETTLE_MS) : pressed;
    if (step.end) await watch.exitOf(current, 1000);
    const fresh = settled.entries.slice(before.entries.length);
    const data = {
      ...base(current), step: step.id, title: step.title, note,
      startedToEnterSeconds: seconds(pressedAt - current.window.startedAt), stepSeconds: seconds(pressedAt - askedAt),
      seen: { ...current.seen }, readyEntry: readyOf(settled.entries),
      exit: current.exit ?? 'alive', exitAfterAskSeconds: current.exit ? seconds(current.exit.at - askedAt) : null, exitAfterEnterSeconds: current.exit ? seconds(current.exit.at - pressedAt) : null,
      atEnter: stateOf(pressed), settled: stateOf(settled), newEntries: fresh.map(summary), newShapes: shapesByKind(fresh), lastThree: lastEntries(settled.entries),
      commandLines: watch.commandLines(current), limitWrites: current.limitWrites,
    };
    if (step.end || step.close) data.cleanup = await close();
    const path = watch.save(`owner-${step.id}.json`, data);
    print(`  Recorded to ${path}`);
    return data;
  }

  return {
    async run(steps) {
      try {
        for (const step of steps) await runStep(step);
        print('\nAll steps are done. Thank you; the records are in .scratch/spike/owner-*.json.');
        return true;
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
        print(`\nStopped: ${error.message}. The open session is being ended.`);
        return false;
      } finally {
        await close();
      }
    },
    async stop() {
      stopped = true;
      close();
      await Promise.allSettled(ends);
    },
  };
}

export function onSignals({ run, input = process.stdin, print = (text) => process.stdout.write(`${text}
`), exit = process.exit }) {
  let interrupts = 0;
  return async (signal) => {
    input.destroy();
    if (signal === 'SIGINT' && ++interrupts === 1) return;
    print(`
${signal}: ending the open session before exiting ...`);
    await run.stop();
    exit(1);
  };
}

export function stepsFrom(steps, from) {
  if (!from) return steps;
  const at = steps.findIndex((step) => step.id === from);
  if (at < 0) throw new Error(`no step ${from}; the steps are ${steps.map((step) => step.id).join(', ')}`);
  const opener = steps.slice(0, at + 1).findLast((step) => step.session);
  return opener === steps[at] || !opener ? steps.slice(at) : [{ ...opener, title: `${opener.title} (again, to open the session)` }, ...steps.slice(at)];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const fromAt = args.indexOf('--from');
  const steps = stepsFrom(STEPS, fromAt >= 0 ? args[fromAt + 1] : null);
  const ask = lineReader();
  const run = guide({ ask });
  const handle = onSignals({ run });
  process.on('SIGINT', () => handle('SIGINT'));
  process.on('SIGTERM', () => handle('SIGTERM'));
  const finished = await run.run(steps);
  process.exit(finished ? 0 : 1);
}
