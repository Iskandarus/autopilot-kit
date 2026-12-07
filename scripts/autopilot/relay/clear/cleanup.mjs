// Reports a finished session through the analyzer and clears it and the run's logs only once the report was sent, for the relay and the editor chat alike.

import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLAIN_ID, mainFolderOf } from '../../analyze/read/folders.mjs';
import { currentJournal } from '../../run/journal.mjs';
import { releaseChatLock } from '../../service/lock.mjs';
import { clearLogs } from './logs.mjs';
import { clearSession } from './remove.mjs';

const REASON_LIMIT = 300;

export const REPORT_FAILED = 'report_failed';
export const CLEANUP_REFUSED = 'cleanup_refused';
export const ANALYZER = [process.execPath, join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'analyze', 'analyze.mjs')];

function lastJson(text) {
  for (const line of text.trim().split(/\r?\n/).reverse()) {
    try {
      return JSON.parse(line);
    } catch {
      continue;
    }
  }
  return null;
}

export function runAnalyzer([command, ...args], journal, cwd, session, startedAt) {
  return new Promise((resolve) => {
    const child = spawn(command, [...args, journal, '--send', ...(session ? ['--session', session] : []), ...(startedAt ? ['--started-at', startedAt] : [])], { cwd, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr = `${stderr}${chunk}`.slice(-2000); });
    child.on('error', (error) => resolve({ ok: false, reason: `the analyzer did not start: ${error.message}` }));
    child.on('close', (code) => {
      if (code !== 0) {
        const tail = stderr.trim().split(/\r?\n/).at(-1) ?? '';
        resolve({ ok: false, reason: `the analyzer exited with code ${code}${tail ? `: ${tail}` : ''}`.slice(0, REASON_LIMIT) });
        return;
      }
      const answer = lastJson(stdout);
      if (answer?.ok === true && answer.sent === true) resolve({ ok: true });
      else resolve({ ok: false, reason: String(answer?.error ?? 'the analyzer did not say the report was sent').slice(0, REASON_LIMIT) });
    });
  });
}

export async function reportAndClear({ root, analyzer }, journal, session, startedAt) {
  const report = await runAnalyzer(analyzer, journal, root, session, startedAt);
  if (!report.ok) return { ok: false, cleared: false, kind: REPORT_FAILED, reason: report.reason };
  const cleared = clearSession(mainFolderOf(root), session);
  if (!cleared.ok) return { ok: false, cleared: false, kind: CLEANUP_REFUSED, reason: cleared.reason };
  const logs = clearLogs(root, journal);
  if (!logs.ok) return { ok: false, cleared: false, kind: CLEANUP_REFUSED, reason: logs.reason };
  return { ok: true, cleared: true, removed: cleared.removed, busy: [...cleared.busy, ...logs.busy], logsRemoved: logs.removed.length };
}

export async function cleanupStep({ root, analyzer = ANALYZER, relay, stateDir }, [session]) {
  if (!session) return { ok: false, reason: 'Name the session: cleanup <session id>.' };
  if (!PLAIN_ID.test(session)) return { ok: false, reason: `"${session}" is not a plain session id: nothing was deleted.` };
  if (relay) return { ok: false, cleared: false, reason: 'A relay session does not run cleanup: the relay reports and clears this session after it ends. Nothing was sent or deleted.' };
  const journal = currentJournal(root);
  if (!journal) return { ok: false, reason: 'There is no open run journal to report: nothing was deleted.' };
  const cleared = await reportAndClear({ root, analyzer }, journal, session);
  if (cleared.ok && stateDir) releaseChatLock(stateDir);
  return cleared;
}
