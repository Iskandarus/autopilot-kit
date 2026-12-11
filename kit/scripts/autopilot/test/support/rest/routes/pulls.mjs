// The fake's REST list of pull requests, filtered as GitHub does: a head of <owner>:<branch> picks the branch, a head without the owner is ignored, and the state is open unless asked.

import { config } from '../../../../config/active.mjs';
import { json, pullUrl } from '../answers.mjs';

const DEFAULT_PAGE = 30;
const LARGEST_PAGE = 100;

const ownerName = () => config().repository.split('/')[0];
const stateOf = (pull) => ((pull.state ?? 'OPEN') === 'OPEN' ? 'open' : 'closed');

function headMatches(head, pull) {
  return !head?.includes(':') || head === `${ownerName()}:${pull.branch}`;
}

export default ({ model }) => [
  ['GET', /^pulls$/, (match, { query }) => {
    const state = query.get('state') ?? 'open';
    const size = Math.min(Number(query.get('per_page') ?? DEFAULT_PAGE), LARGEST_PAGE);
    const listed = Object.entries(model.pulls)
      .filter(([, pull]) => (state === 'all' || stateOf(pull) === state) && headMatches(query.get('head'), pull))
      .sort(([a], [b]) => Number(b) - Number(a))
      .slice(0, size)
      .map(([number, pull]) => ({ number: Number(number), state: stateOf(pull), html_url: pullUrl(number), head: { ref: pull.branch, label: `${ownerName()}:${pull.branch}` } }));
    return json(listed);
  }],
];
