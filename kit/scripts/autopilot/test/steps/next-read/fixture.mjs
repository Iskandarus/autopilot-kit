// The roadmap of 20 rows the batched read tests share, and a run of next on it that keeps the gh calls with the requests sent on stdin.

import { mainFolder } from '../../support/sandbox.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { withService } from '../../support/fake-service.mjs';

const MILESTONES_LIST = /repos\/\{owner\}\/\{repo\}\/milestones /;

export const filesOf = (number) => `## Files / modules\n\n- \`app/lib/f${number}.dart\`\n\n## Test cases\n\nNone\n`;

const F20 = [
  ...[8001, 8002, 8003, 8004, 8005, 8006, 8007, 8008].map((issue) => [issue, 'Todo']),
  [8009, 'Todo', { labels: ['reopened'] }],
  [8010, 'In progress'],
  [8011, 'In progress'],
  [8012, 'In test'],
  [8013, 'Waiting for owner'],
  [8014, 'Blocked'],
  [8015, 'Blocked'],
  [8016, 'Backlog'],
  [8017, 'Backlog', { labels: ['on-hold'] }],
  [8018, 'Done', { state: 'CLOSED' }],
  [8019, 'Todo', { state: 'CLOSED' }],
  [8020, null],
];

/** The board, issues and rows of the 20-row roadmap, fresh for each test. */
export function f20() {
  const board = {};
  const issues = {};
  for (const [issue, status, extra = {}] of F20) {
    if (status) board[issue] = status;
    issues[issue] = { state: 'OPEN', labels: [], body: filesOf(issue), ...extra };
  }
  const rows = F20.map(([issue]) => ({ issue, title: `Task ${issue}`, status: issue === 8012 ? 'test' : 'todo' }));
  return { board, issues, rows, agents: { 8012: 'qa-desktop' }, testOn: { 8012: 'Desktop' } };
}

let service = null;

export const closeService = async () => {
  await service?.close();
  service = null;
};

/** Runs next on the roadmap, with the cards of `archived` archived; answers its result, the journal, the fake GitHub, the gh calls and the GraphQL requests. */
export async function runNext({ rows, archived = [], ...github }) {
  const journal = [];
  return withService({ journal, rows }, async (started) => {
    service = started;
    const model = fakeGitHub({ journal, ...github });
    for (const issue of archived) model.archived.add(issue);
    const fake = replaceRunner(null);
    try {
      const requests = [];
      replaceRunner((command, args, options = {}) => {
        if (command === 'gh' && args[0] === 'api' && args[1] === 'graphql' && args.includes('--input')) requests.push(JSON.parse(options.input).query);
        return fake(command, args, options);
      });
      const context = { ...mainFolder(), service: started.client() };
      const result = await steps.next(context);
      const calls = model.commands.filter((line) => line.startsWith('gh ') && !MILESTONES_LIST.test(line));
      return { result, journal, model, calls, requests, rowsSent: journal.filter((line) => line.startsWith('row ')) };
    } catch (error) {
      replaceRunner(fake);
      throw error;
    }
  });
}

/** The issue numbers a batched request asks for, in its order. */
export const aliasedIssues = (query) => [...query.matchAll(/i\d+: issue\(number: (\d+)\)/g)].map((found) => Number(found[1]));
