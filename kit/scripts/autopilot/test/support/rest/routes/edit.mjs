// The fake's REST edit of an issue: the keys of the JSON on stdin applied, body, state and milestone, the answer the issue as it reads.

import { ISSUE_ID_BASE, issueUrl, json } from '../answers.mjs';

export default ({ issue, journal }) => [
  ['PATCH', /^issues\/(\d+)$/, ([, number], { input }) => {
    const target = issue(Number(number));
    const { body, state, milestone } = JSON.parse(input);
    if (body !== undefined) target.body = body;
    if (state !== undefined) target.state = state.toUpperCase();
    if (milestone !== undefined) target.milestone = milestone;
    journal.push(milestone !== undefined ? `milestone ${number} ${milestone}` : state === undefined ? `edit ${number}` : `${state} ${number}`);
    return json({ id: ISSUE_ID_BASE + Number(number), number: Number(number), html_url: issueUrl(number), state: String(target.state).toLowerCase(), body: target.body });
  }],
];
