// The fake's REST read of an issue and the list of the open ones with their sub_issues_summary from model.parents, newest first, page by page; from the model's issue as GitHub answers it: the state in lower case, the url as html_url, the body maybe null.

import { ISSUE_ID_BASE, issueUrl, json } from '../answers.mjs';

const PAGE = 30;

export default ({ issue, model }) => [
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
  ['GET', /^issues$/, (match, { query }) => {
    const size = Math.min(Number(query.get('per_page') ?? PAGE), 100);
    const from = (Number(query.get('page') ?? 1) - 1) * size;
    const summary = (number) => {
      const parts = Object.keys(model.parents).filter((child) => model.parents[child] === number);
      const completed = parts.filter((child) => model.issues[child]?.state === 'CLOSED').length;
      return { total: parts.length, completed, percent_completed: parts.length === 0 ? 0 : Math.floor((completed / parts.length) * 100) };
    };
    const open = Object.keys(model.issues).map(Number).filter((number) => model.issues[number].state === 'OPEN').sort((a, b) => b - a);
    return json(open.slice(from, from + size).map((number) => ({ number, state: 'open', title: model.issues[number].title ?? `Task ${number}`, html_url: issueUrl(number), sub_issues_summary: summary(number), ...(model.issues[number].pull ? { pull_request: { url: issueUrl(number) } } : {}) })));
  }],
];
