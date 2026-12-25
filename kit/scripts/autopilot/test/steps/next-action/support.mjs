// A run of next with flow.next on and the roles core and docs: issue bodies by their parts, the events, agents and questions planted as files, and the action of each row.

import { mainFolder } from '../../support/sandbox.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, useConfig } from '../../../config/active.mjs';
import { updateState } from '../../../service/state.mjs';
import { keepQuestion } from '../../../service/state/questions.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

const RUN = 'run-2026-12-01-0900';
const LISTS = ['reopened', 'todo', 'backlog', 'blocked', 'inFlight'];

export const ROLES = {
  core: { folders: ['app/'], description: 'Works in app/', model: 'sonnet', review: 'reviewer' },
  docs: { folders: ['docs/'], description: 'Works on the docs', model: 'haiku', review: 'lead' },
};

const CASES = '## Test cases\n\n| ID | Kind | Level | Case | Covers |\n|---|---|---|---|---|\n| TC-pause-01 | happy | unit | Given x, when y, then z | AC1 |\n';

/** The body of a task; a part given as null is left out. */
export function bodyOf({ role = 'core', slug = 'pause', files = ['app/lib/a.dart'], doneWhen = 'It pauses.', cases = CASES, model = 'Sonnet' } = {}) {
  return [
    role === null ? null : `Role: ${role}`,
    slug === null ? null : `Slug: ${slug}`,
    `\n## Done when\n\n${doneWhen}\n`,
    files === null ? null : `## Files / modules\n\n${files.map((file) => `- \`${file}\``).join('\n')}\n`,
    cases,
    `## Suggested model\n\n**${model}** (confidence: High).`,
  ].filter((part) => part !== null).join('\n');
}

/** An open issue whose body has these parts, by default with a file of its own. */
export const task = (number, parts = {}, labels = []) => ({ state: 'OPEN', labels, body: bodyOf({ files: [`app/lib/f${number}.dart`], ...parts }) });

export const inProgress = (number, parts) => ({ ...task(number, parts), status: 'In progress' });
export const inBlocked = (number, labels) => ({ ...task(number, {}, labels), status: 'Blocked' });

export const at = (minute, event, fields = {}) => ({ ts: `2026-12-01T09:${String(minute).padStart(2, '0')}:00.000Z`, event, ...fields });

/** The run of the journal: its State lines under the `heading`, or its whole `text`, and its events, one given as a string written as it is. */
export function plantRun(model, { state = [], events = [], heading = '## State', text = null }) {
  const folder = join(model.commonDir, 'autopilot');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${RUN}.md`), text ?? ['Status: running', '# Autopilot run', '', '## Open items', '', heading, '', ...state, '', '## This session', ''].join('\n'));
  writeFileSync(join(folder, `${RUN}.events.jsonl`), events.map((event) => `${typeof event === 'string' ? event : JSON.stringify(event)}\n`).join(''));
}

const question = (issue, extra = {}) => ({ issue, title: `Task ${issue}`, question: 'Which one?', options: ['A', 'B'], session: null, at: '2026-12-01T09:00:00.000Z', ...extra });

export const plantQuestion = (context, issue, extra) => updateState(context.stateDir, (data) => keepQuestion(data, question(issue, extra)), context.stateLock);

/** Runs next over `issues`, `{number: {status, row, ...task}}` in roadmap order, `status` the column of the card and `row` that of the roadmap, with `settings` laid over the configuration, and answers its result and the actions by issue. */
export async function runNext({ issues, atOnce = 3, run = {}, prepare = () => {}, flow = { review: false, next: true }, settings = {}, ...github }) {
  const numbers = Object.keys(issues).map(Number);
  const rows = numbers.map((issue) => ({ issue, title: `Task ${issue}`, status: issues[issue].row ?? 'todo' }));
  const board = Object.fromEntries(numbers.map((issue) => [issue, issues[issue].status ?? 'Todo']));
  const previous = useConfig({ ...config(), roles: ROLES, tasks: { atOnce }, flow, ...settings });
  const service = await fakeService({ rows });
  try {
    const model = fakeGitHub({ issues, board, ...github });
    const context = { ...mainFolder(), service: service.client() };
    plantRun(model, run);
    prepare({ model, context });
    const result = await steps.next(context);
    return { result, actions: Object.fromEntries(LISTS.flatMap((list) => result[list] ?? []).map((row) => [row.issue, row.action])) };
  } finally {
    useConfig(previous);
    await service.close();
  }
}
