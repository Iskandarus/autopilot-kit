// The fake's REST edit of an issue: its body replaced from the JSON on stdin, the answer the issue as it reads.

import { ISSUE_ID_BASE, issueUrl, json } from '../answers.mjs';

export default ({ issue, journal }) => [
  ['PATCH', /^issues\/(\d+)$/, ([, number], { input }) => {
    const target = issue(Number(number));
    target.body = JSON.parse(input).body;
    journal.push(`edit ${number}`);
    return json({ id: ISSUE_ID_BASE + Number(number), number: Number(number), html_url: issueUrl(number), body: target.body });
  }],
];
