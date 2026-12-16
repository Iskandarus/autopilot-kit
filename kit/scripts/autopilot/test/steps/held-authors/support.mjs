// The world of the held-author tests: roadmap rows with their cards in the columns a test names, each issue with its author and association, and the context of a main folder with its service.

import { mainFolder } from '../../support/sandbox.mjs';
import { STATUS } from '../../../parallel/project.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { withService } from '../../support/fake-service.mjs';

/** A roadmap row in the column of `step`, its issue opened by `author` with `association`. */
export const row = (issue, step, author, association, extra = {}) => ({ issue, step, model: { state: 'OPEN', labels: [], author, association, ...extra } });

/** Runs `act({context, github, journal, service})` on the rows, with `github` the other options of the fake GitHub, and closes the service. */
export function inWorld(rows, act, github = {}) {
  const journal = [];
  return withService({ journal, rows: rows.map(({ issue, step }) => ({ issue, title: `Task ${issue}`, status: step })) }, async (service) => {
    const model = fakeGitHub({
      journal,
      board: Object.fromEntries(rows.map(({ issue, step }) => [issue, STATUS[step]])),
      issues: Object.fromEntries(rows.map(({ issue, model: issueModel }) => [issue, issueModel])),
      ...github,
    });
    const result = await act({ context: { ...mainFolder(), service: service.client() }, github: model, journal, service });
    await service.close();
    return result;
  });
}

export const numbers = (list) => list.map((entry) => entry.issue);
