// The fake's REST lists a read step asks for: the tags, the comments, reviews and commits of a pull request, the comments of every issue, the timeline of an issue, the commits, one commit, a comparison and the runs of the actions from model.lists keyed by the endpoint without its repository prefix; the milestones from model.milestones (or model.lists) as GitHub pages them, open ones unless state says otherwise, and a new milestone from the JSON on stdin; an issue of another repository from model.elsewhere keyed `<owner>/<repo>#<n>` as `{state, reason, pull}`, 404 without it.

import { httpError, json } from '../answers.mjs';

const PAGE = 30;
const milestoneUrl = (number) => `https://github.com/owner/repo/milestone/${number}`;

const listed = (model, query) => {
  const wanted = query.get('state') ?? 'open';
  const size = Math.min(Number(query.get('per_page') ?? PAGE), 100);
  const from = (Number(query.get('page') ?? 1) - 1) * size;
  const all = model.milestones ?? model.lists?.milestones ?? [];
  return all.filter(({ state = 'open' }) => wanted === 'all' || state === wanted).slice(from, from + size).map((milestone) => (milestone.number === undefined ? milestone : { html_url: milestoneUrl(milestone.number), ...milestone }));
};

export default ({ model, journal }) => [
  ['GET', /^(tags|pulls\/\d+\/(?:comments|reviews|commits)|commits(?:\/[^/]+)?|compare\/.+|actions\/runs(?:\/\d+)?|issues\/comments|issues\/\d+\/timeline)$/, ([path]) => json(model.lists?.[path] ?? [])],
  ['GET', /^repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/, ([, repository, number]) => {
    const found = model.elsewhere?.[`${repository}#${number}`];
    return found ? json({ number: Number(number), state: found.state, state_reason: found.reason ?? null, ...(found.pull ? { pull_request: {} } : {}) }) : httpError(404, 'Not Found');
  }],
  ['GET', /^milestones$/, (match, { query }) => json(listed(model, query))],
  ['POST', /^milestones$/, (match, { input }) => {
    const { title, description = null, due_on: due = null } = JSON.parse(input);
    model.milestones ??= [];
    const number = Math.max(0, ...model.milestones.map((milestone) => milestone.number)) + 1;
    const made = { number, title, state: 'open', description, due_on: due };
    model.milestones.push(made);
    journal.push(`milestone ${number} created`);
    return json({ ...made, html_url: milestoneUrl(number) });
  }],
];
