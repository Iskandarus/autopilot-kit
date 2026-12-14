// The fixture of the tasks-at-once tests: a roadmap whose rows and board cards are in the columns a test names, and the context of a main folder with its service.

import { mainFolder } from '../../support/sandbox.mjs';
import { STATUS } from '../../../parallel/project.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const BEGUN = 7010;
export const BRANCH = 'flutter/new-thing';
export const TITLES = { 7001: 'Pause upload', 7002: 'Rename spaces', 7003: 'Fix login', 7004: 'Move files' };

/** A row of the roadmap and the card of its task, both in the column `status` names. */
export const row = (issue, status, labels = [], state = 'OPEN') => ({ issue, title: TITLES[issue] ?? `Task ${issue}`, status, labels, state });

/** The service, the fake of git and GitHub, the journal they share and the context of a main folder, for the `rows`; `folder` is the main folder of another session of the same project. */
export async function arrange(rows, { folder = mainFolder(), github: options = {} } = {}) {
  const journal = [];
  const service = await fakeService({ journal, rows: rows.map(({ issue, title, status }) => ({ issue, title, status })) });
  const github = fakeGitHub({
    journal,
    board: Object.fromEntries(rows.map(({ issue, status }) => [issue, STATUS[status]])),
    issues: Object.fromEntries(rows.map(({ issue, labels, state }) => [issue, { state, labels }])),
    ...options,
  });
  return { service, github, journal, context: { ...folder, service: service.client() }, folder };
}

export const inWork = [row(7001, 'progress'), row(7002, 'review'), row(7003, 'readytest')];
export const begun = row(BEGUN, 'todo');
