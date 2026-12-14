// The fake's REST edit of an issue: the keys of the JSON on stdin applied, body and state only, the answer the issue as it reads.

import { ISSUE_ID_BASE, issueUrl, json } from '../answers.mjs';

export default ({ issue, journal }) => [
  ['PATCH', /^issues\/(\d+)$/, ([, number], { input }) => {
    const target = issue(Number(number));
    const { body, state } = JSON.parse(input);
    if (body !== undefined) target.body = body;
    if (state !== undefined) target.state = state.toUpperCase();
    journal.push(state === undefined ? `edit ${number}` : `${state} ${number}`);
    return json({ id: ISSUE_ID_BASE + Number(number), number: Number(number), html_url: issueUrl(number), state: String(target.state).toLowerCase(), body: target.body });
  }],
];
