// A feature plan for the plan step: parent 500 "Feature X" with a complete Plan section and the sub-issues 501 (core/x-one, D1) and 502 (docs/x-docs, D2), the fake GitHub, the fake service and the clock at 2026-12-21T09:30:00Z.

import { mainFolder } from '../../support/sandbox.mjs';
import { createHash } from 'node:crypto';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const PARENT = 500;
export const AGREED_AT = Date.parse('2026-12-21T09:30:00Z');

const LONG = Array.from({ length: 80 }, (_, at) => `- Step ${at + 1}: the step reads the parent, its sub-issues and their bodies, and writes nothing.`).join('\n');

export const PLAN_PARTS = {
  Implementation: LONG,
  Limits: '- At most 60 changed lines in a task.',
  Decisions: '- The record is a comment of the signed-in account.',
  'Trade-offs': '- A deleted comment takes its agreement with it.',
};

export const planText = (parts = PLAN_PARTS) => Object.entries(parts).map(([name, text]) => `### ${name}\n\n${text}`).join('\n\n');

export const parentBody = (plan = planText()) => `## Why\n\nA feature in parts.\n\n## Plan\n\n${plan}\n\n## Dependencies\n\n- None\n`;

export const D1 = '- [ ] AC1: the first part answers ok.\n- [ ] AC2: the first part refuses a bad input.';
export const D2 = '- [ ] AC1: the docs name the first part.';

export const taskBody = ({ role, slug, doneWhen, ownerPaths = null }) => [role === null ? null : `Role: ${role}`, slug === null ? null : `Slug: ${slug}`, ownerPaths === null ? null : `Owner paths: ${ownerPaths}`, '', '## Why', '', 'A part of the feature.', '', ...(doneWhen === null ? [] : ['## Done when', '', doneWhen, '']), '## Test cases', '', 'None (a fake task)', ''].filter((line) => line !== null).join('\n');

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** The six lines of the record of version 1 of the plan as it stands. */
export const recordOfVersion1 = () => ['Plan agreed: version 1', 'By: the owner in the chat', 'At: 2026-12-21 14:30 (09:30 UTC)', `Plan: ${sha256(planText())}`, `Task: 501 core/x-one ${sha256(D1)}`, `Task: 502 docs/x-docs ${sha256(D2)}`].join('\n');

/** The `client` of the service, one that takes no files unless `takesFiles`. */
export const clientFor = (client, takesFiles) => (takesFiles ? client : { ...client, sendFile: async () => 'missing' });

export async function planWorld({ issues = {}, parents = { 501: PARENT, 502: PARENT }, takesFiles = false } = {}) {
  const service = await fakeService();
  const github = fakeGitHub({
    issues: {
      [PARENT]: { state: 'OPEN', labels: [], title: 'Feature X', body: parentBody() },
      501: { state: 'OPEN', labels: [], title: 'X one', body: taskBody({ role: 'core', slug: 'x-one', doneWhen: D1 }) },
      502: { state: 'OPEN', labels: [], title: 'X docs', body: taskBody({ role: 'docs', slug: 'x-docs', doneWhen: D2 }) },
      ...issues,
    },
    parents,
  });
  const context = { ...mainFolder(), service: clientFor(service.client(), takesFiles), now: () => AGREED_AT };
  return {
    service,
    github,
    context,
    plan: (...args) => steps.plan(context, args),
    posted: () => github.comments.filter((comment) => comment.issue === PARENT).map((comment) => comment.body),
    notices: () => service.state.notices.map((notice) => notice.text),
    say: (body, more = {}) => github.comments.push({ issue: PARENT, body, text: body, ...more }),
  };
}
