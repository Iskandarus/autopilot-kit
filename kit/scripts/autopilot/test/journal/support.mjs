// A started run in the sandbox: the main folder, a fake GitHub and service, and the files of the run.

import { mainFolder } from '../support/sandbox.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

export const clockAt = (iso) => mock.timers.enable({ apis: ['Date'], now: new Date(iso) });

export async function sandboxRun() {
  const service = await fakeService();
  const github = fakeGitHub();
  const context = { ...mainFolder(), service: service.client() };
  const folder = join(github.commonDir, 'autopilot');
  const close = async () => {
    mock.timers.reset();
    await service.close();
  };
  return { service, github, context, folder, close };
}

export async function startedRun(iso = '2026-10-20T09:00:00.000Z') {
  const run = await sandboxRun();
  try {
    clockAt(iso);
    const started = await steps.start(run.context);
    return {
      ...run,
      ...started,
      decisions: started.decisions[0],
      decisionFiles: started.decisions,
      historyPath: started.journal.replace(/\.md$/, '.history.md'),
      read: (path) => readFileSync(path, 'utf8'),
      write: (text) => writeFileSync(started.journal, text),
      start: () => steps.start(run.context),
      handoff: (extra = {}) => steps.log(run.context, ['handoff', JSON.stringify({ reason: 'batch', ...extra })]),
    };
  } catch (error) {
    await run.close();
    throw error;
  }
}

export const headingsOf = (text) => text.split('\n').filter((line) => line.startsWith('## ')).map((line) => line.slice(3));

export const merged = (journal, issue) => writeFileSync(journal.replace(/\.md$/, '.events.jsonl'), `${JSON.stringify({ ts: '2026-10-20T09:30:00.000Z', event: 'merged', issue, pr: 900 + issue })}\n`, { flag: 'a' });
