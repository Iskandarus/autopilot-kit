// One interactive autopilot session with Remote Control in a window of its own: its command line, its transcripts watched for the closing line, silence, a plan limit and the loss of Remote Control, how its window ended, its tree ended and its transcript kept in the logs.

import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { relayName } from '../../config/active.mjs';
import { mainFolderOf } from '../../analyze/read/folders.mjs';
import { runFolder } from '../../run/journal.mjs';
import { endOfExit } from '../ends/classify.mjs';
import { hostedWindows } from '../window/hosted.mjs';
import { mcpArgs } from '../mcp/servers.mjs';
import { claudeArgs } from '../window/launch.mjs';
import { recordsFolder } from '../window/records.mjs';
import { limitHitReason } from './limits.mjs';
import { promptArg } from './prompt.mjs';
import { REAL_CLOCK, SETTINGS } from './run.mjs';
import { leadReader, limitHitOf, sizesOf, transcriptsOf } from './transcript.mjs';

export const POLL_MS = 5000;
export const NO_TRANSCRIPT_MS = 2 * 60 * 1000;
export const TURN_END_GRACE_MS = 30 * 1000;
export const NO_TRANSCRIPT = 'no transcript appeared within 2 minutes of its start';
const DROPPED = ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_PID'];

export const windowName = ({ number, kind, id }) => `${relayName()} relay ${number} ${kind} ${id.slice(0, 8)}`;

export const interactiveEnv = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !DROPPED.includes(name.toUpperCase())));

const silence = (idleMs) => `its transcripts did not change for ${Math.round(idleMs / 60000)} minutes and it was stopped`;

const running = (closing) => (closing.agentsRunning > 0 ? `it ended with ${closing.agentsRunning} agents still running` : null);

const cutBy = (why, limitHit = null) => ({ code: null, closing: null, cut: true, why, limitHit });

function closedBy(closing) {
  const why = running(closing);
  return { code: null, closing, cut: why !== null, why, limitHit: null };
}

function exitedBy(exit, state) {
  const { closing } = state;
  if (!closing) return { code: exit.code, closing: null, cut: true, limitHit: null, ...endOfExit(exit, state) };
  const why = running(closing);
  return { code: exit.code, closing, cut: why !== null, why, limitHit: null };
}

const stepOf = (step) => step && { ended: step.ended.length, skipped: step.skipped.map(({ pid, reason }) => ({ pid, reason })), code: step.code };

export const endOf = ({ tree, sweep, exit }) => ({ tree: stepOf(tree), sweep: stepOf(sweep) ?? null, exit: exit?.code ?? null });

function watch(window, transcripts, { clock, idleMs, onLost }) {
  const read = leadReader(transcripts.main);
  const startedAt = clock.now();
  let sizes = null;
  let changedAt = startedAt;
  let closingSeen = null;
  let closingSeenAt = null;
  let lostSeen = false;
  let exit = null;
  window.ended.then((value) => { exit = value ?? { code: null }; });
  return new Promise((resolve) => {
    const finish = async (outcome) => {
      const end = await window.end();
      resolve({ ...outcome, window: endOf(end) });
    };
    const outcomeAt = (now) => {
      const seen = sizesOf(transcripts);
      if (seen !== sizes) [sizes, changedAt] = [seen, now];
      const state = read();
      if (state.remoteControlLost && !lostSeen) {
        lostSeen = true;
        onLost();
      }
      const hit = limitHitOf(state);
      if (hit) return cutBy(limitHitReason(hit), hit);
      if (state.closing !== closingSeen) [closingSeen, closingSeenAt] = [state.closing, state.closing ? now : null];
      if (state.closing && (state.turnEnded || now - closingSeenAt >= TURN_END_GRACE_MS)) return closedBy(state.closing);
      if (exit) return exitedBy(exit, state);
      if (!existsSync(transcripts.main) && now - startedAt >= NO_TRANSCRIPT_MS) return cutBy(NO_TRANSCRIPT);
      return now - changedAt >= idleMs ? cutBy(silence(idleMs)) : null;
    };
    const poll = () => {
      const outcome = outcomeAt(clock.now());
      if (outcome) finish(outcome);
      else clock.setTimer(poll, closingSeenAt === null ? POLL_MS : Math.min(POLL_MS, closingSeenAt + TURN_END_GRACE_MS - clock.now()));
    };
    clock.setTimer(poll, POLL_MS);
  });
}

function keepTranscript(runs, id, main) {
  const logs = join(runs, 'logs');
  mkdirSync(logs, { recursive: true });
  const kept = join(logs, `session-${id}.jsonl`);
  if (existsSync(main)) copyFileSync(main, kept);
  else writeFileSync(kept, '');
}

export async function runInteractiveSession({ root, name, host = hostedWindows({ folder: recordsFolder(root) }), clock = REAL_CLOCK, idleMs, env, model = null, settings = SETTINGS, log = () => {} }, id, prompt) {
  const runs = runFolder(root);
  const transcripts = transcriptsOf(mainFolderOf(root), id);
  const { args: mcp, problem } = mcpArgs(root);
  if (problem) log({ event: 'mcp_list', session: id, problem });
  const args = claudeArgs({ name, id, prompt: promptArg(runs, id, prompt), settings, model, mcp });
  const window = host.open({ title: name, command: 'claude', args, cwd: root, env: interactiveEnv(env), id });
  const onLost = () => log({ event: 'remote_control_lost', session: id });
  const outcome = await watch(window, transcripts, { clock, idleMs, onLost });
  keepTranscript(runs, id, transcripts.main);
  return { id, prompt, ...outcome };
}
