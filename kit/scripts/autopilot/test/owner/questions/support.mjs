// A question of no task asked in the sandbox: the words of the cases, a session by its id, and a run with the service, the fake GitHub and the state file.

import { mainFolder } from '../../support/sandbox.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { questionHash } from '../../../parallel/issues.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const TASK = 7012;
export const MADE = 7013;
export const TITLE = 'Close the finished parent';
export const QUESTION = 'Close it now?';
export const OPTIONS = ['Close it (recommended)', 'Keep it open'];
export const ASK_NEW = ['--new', TITLE, QUESTION, ...OPTIONS];
export const MARKER = `<!-- autopilot question-issue ${questionHash(`${TITLE}\n${QUESTION}`)} -->`;

export const openIssue = (title, more = {}) => ({ state: 'OPEN', labels: [], title, ...more });

export async function questionRun({ rows = [{ issue: TASK, title: 'Pause an upload', status: 'progress' }], issues = { [TASK]: openIssue('Pause an upload') }, board = { [TASK]: 'In progress' } } = {}) {
  const journal = [];
  const service = await fakeService({ journal, rows });
  const github = fakeGitHub({ journal, issues, board });
  const context = { ...mainFolder(), service: service.client() };
  return {
    service,
    github,
    context,
    journal,
    ask: (...args) => steps.ask(context, args),
    counts: () => [journal.filter((line) => /^issue \d+ created$/.test(line)).length, github.comments.length, service.state.questions.length],
    state: () => JSON.parse(readFileSync(join(context.stateDir, 'service.json'), 'utf8')),
  };
}

/** Runs the steps after it as the session `id`, or as none. */
export function asSession(id) {
  if (id) process.env.CLAUDE_CODE_SESSION_ID = id;
  else delete process.env.CLAUDE_CODE_SESSION_ID;
}
