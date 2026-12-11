// The fake's REST read of an issue, from the model's issue as GitHub answers it: the state in lower case, the url as html_url, the body maybe null.

import { ISSUE_ID_BASE, issueUrl, json } from '../answers.mjs';

export default ({ issue }) => [
  ['GET', /^issues\/(\d+)$/, ([, number]) => {
    const target = issue(Number(number));
    return json({
      id: ISSUE_ID_BASE + Number(number),
      node_id: `I_fake${number}`,
      number: Number(number),
      state: String(target.state).toLowerCase(),
      title: target.title ?? `Task ${number}`,
      html_url: issueUrl(number),
      body: target.body ?? null,
      labels: target.labels.map((name) => ({ name })),
    });
  }],
];
