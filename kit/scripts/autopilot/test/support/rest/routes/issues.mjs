// The fake's REST read of an issue and the list of the open ones with their sub_issues_summary from model.parents, newest first, page by page, and a new issue from the JSON on stdin, numbered one above the highest; from the model's issue as GitHub answers it: the state in lower case, the url as html_url, the body maybe null.
// The events of an issue are one labeled event of owner-released at its releasedAt, none without it, paged as the list.
// The signed-in account is SIGNED_IN, the author of every issue and comment whose model names no other `author` (null for a deleted account), with the association OWNER unless it names its `association` (null for none).

import { ISSUE_ID_BASE, issueUrl, json } from '../answers.mjs';

const PAGE = 30;
export const SIGNED_IN = 'the-owner';

/** The author fields of a model's issue or comment as REST answers them. */
export const restAuthor = (item) => ({ user: item.author === null ? null : { login: item.author ?? SIGNED_IN }, ...(item.association === null ? {} : { author_association: item.association ?? 'OWNER' }) });

const summaryOf = (model, number) => {
  const parts = Object.keys(model.parents).filter((child) => model.parents[child] === number);
  const completed = parts.filter((child) => model.issues[child]?.state === 'CLOSED').length;
  return { total: parts.length, completed, percent_completed: parts.length === 0 ? 0 : Math.floor((completed / parts.length) * 100) };
};

const eventsOf = (target) => (target.releasedAt ? [{ id: 1, event: 'labeled', label: { name: 'owner-released' }, actor: { login: SIGNED_IN }, created_at: target.releasedAt }] : []);

const pageOf = (list, query) => {
  const size = Math.min(Number(query.get('per_page') ?? PAGE), 100);
  const from = (Number(query.get('page') ?? 1) - 1) * size;
  return list.slice(from, from + size);
};

const milestoneOf = (model, number) => (number == null ? null : { number, title: model.milestones?.find((found) => found.number === number)?.title });

export default ({ issue, model, journal }) => [
  ['GET', /^user$/, () => json({ login: SIGNED_IN })],
  ['POST', /^issues$/, (match, { input }) => {
    const { title, body } = JSON.parse(input);
    const number = Math.max(0, ...Object.keys(model.issues).map(Number)) + 1;
    model.issues[number] = { state: 'OPEN', labels: [], title, body, author: SIGNED_IN };
    journal.push(`issue ${number} created`);
    return json({ number, state: 'open', title, body, html_url: issueUrl(number) });
  }],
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
      ...restAuthor(target),
      milestone: milestoneOf(model, target.milestone),
      sub_issues_summary: summaryOf(model, Number(number)),
      ...(target.pull ? { pull_request: { url: issueUrl(number) } } : {}),
    });
  }],
  ['GET', /^issues\/(\d+)\/events$/, ([, number], { query }) => json(pageOf(eventsOf(issue(Number(number))), query))],
  ['GET', /^issues$/, (match, { query }) => {
    const open = Object.keys(model.issues).map(Number).filter((number) => model.issues[number].state === 'OPEN').sort((a, b) => b - a);
    return json(pageOf(open, query).map((number) => ({ number, state: 'open', title: model.issues[number].title ?? `Task ${number}`, body: model.issues[number].body ?? null, labels: model.issues[number].labels.map((name) => ({ name })), ...restAuthor(model.issues[number]), html_url: issueUrl(number), sub_issues_summary: summaryOf(model, number), ...(model.issues[number].pull ? { pull_request: { url: issueUrl(number) } } : {}) })));
  }],
];
