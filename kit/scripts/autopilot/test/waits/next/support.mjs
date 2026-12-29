// A run of next at a set moment over tasks that wait for issue 593 of another repository: the fake GitHub and service stay for the next run, and the pauses of refused calls are counted.

import { mainFolder } from '../../support/sandbox.mjs';
import { afterEach } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { replacePause } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

useConfig({ ...config(), repository: 'owner/repo' });

export const NOW = Date.parse('2026-12-30T09:00:00Z');
export const SOON = '2026-12-30T09:00:01Z';
export const linkOf = (number) => `https://github.com/other-owner/other-repo/issues/${number}`;
export const readOf = (number) => `gh api repos/other-owner/other-repo/issues/${number}`;
export const LINK = linkOf(593);
export const DONE = { state: 'closed', reason: 'completed' };
export const OUTSIDER = { author: 'outsider', association: 'NONE' };

export const bodyWith = (...lines) => `## Goal\n\nSomething.  \n\n## Files / modules\n\n- \`app/lib/f.dart\`\n\n## Dependencies\n\n none.\n${lines.map((line) => `${line}\n`).join('')}\nThe end.\n`;
export const waiting = (lines, fields = {}) => ({ state: 'OPEN', labels: [], body: bodyWith(...lines), status: 'Blocked', ...fields });

const started = [];

afterEach(async () => {
  replacePause(null);
  await Promise.all(started.splice(0).map((service) => service.close()));
});

/** The project with `issues`, `{number: {status, ...issue}}` in roadmap order, and `elsewhere` the state of the other repository's issues by number. */
export async function project({ issues, elsewhere = { 593: DONE }, flow = null, ...options }) {
  const numbers = Object.keys(issues).map(Number);
  const board = Object.fromEntries(numbers.map((number) => [number, issues[number].status]));
  const service = await fakeService({ rows: numbers.map((issue) => ({ issue, title: `Task ${issue}`, status: 'blocked' })) });
  started.push(service);
  const github = fakeGitHub({ issues, board, ...options });
  github.elsewhere = Object.fromEntries(Object.entries(elsewhere).map(([number, state]) => [`other-owner/other-repo#${number}`, state]));
  const pauses = [];
  replacePause((ms) => pauses.push(ms));
  const context = { ...mainFolder(), service: service.client(), clock: { now: () => NOW } };
  const run = async (step = 'next') => {
    const previous = useConfig({ ...config(), ...(flow ? { flow } : {}) });
    try {
      return await steps[step](context);
    } finally {
      useConfig(previous);
    }
  };
  return { github, service, context, pauses, next: () => run(), start: () => run('start'), rowStatus: (issue) => service.state.rows.find((row) => row.issue === issue).status };
}

export const FLOW = { review: false, next: true };
export const otherReads = (github) => github.restCalls.filter(({ line }) => line.includes('other-owner/')).map(({ line }) => line);
export const editsOf = (github, number) => github.restCalls.filter(({ line }) => line.startsWith(`gh api --method PATCH repos/{owner}/{repo}/issues/${number} `));
export const cardMoves = (github) => github.restCalls.filter(({ line }) => /--method PATCH \S+\/projectsV2\//.test(line));
export const rowOf = (list, issue) => list.find((row) => row.issue === issue);
export const issuesOf = (list) => list.map(({ issue }) => issue);
