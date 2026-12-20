// The fake's REST pull requests from the model's, as GitHub answers them: one by its number, its files page by page, and the list filtered as GitHub does,
// where a head of <owner>:<branch> picks the branch, a head without the owner is ignored, and the state is open unless asked; the newest created comes first.
// A model pull request holds gh's words (state OPEN, CLOSED or MERGED, mergeable MERGEABLE, CONFLICTING or UNKNOWN), its head commit, the sha of its merge, files, body, closes and created date.

import { config } from '../../../../config/active.mjs';
import { httpError, json, pullUrl } from '../answers.mjs';

const DEFAULT_PAGE = 30;
const LARGEST_PAGE = 100;
const MERGEABLE = { MERGEABLE: true, CONFLICTING: false, UNKNOWN: null };
const CREATED_BASE = Date.parse('2026-01-01T00:00:00Z');

const ownerName = () => config().repository.split('/')[0];
const stateOf = (pull) => ((pull.state ?? 'OPEN') === 'OPEN' ? 'open' : 'closed');
const mergedAt = (pull) => (pull.state === 'MERGED' ? pull.mergedAt ?? '2026-12-09T10:00:00Z' : null);
const createdAt = (number, pull) => pull.created ?? new Date(CREATED_BASE + Number(number) * 60 * 1000).toISOString();
const pageSize = (query) => Math.min(Number(query.get('per_page') ?? DEFAULT_PAGE), LARGEST_PAGE);

function headMatches(head, pull) {
  return !head?.includes(':') || head === `${ownerName()}:${pull.branch}`;
}

const listItem = (number, pull) => ({
  number: Number(number),
  state: stateOf(pull),
  merged_at: mergedAt(pull),
  merge_commit_sha: pull.sha ?? null,
  created_at: createdAt(number, pull),
  body: pull.body ?? null,
  html_url: pullUrl(number),
  head: { ref: pull.branch, sha: pull.head ?? 'feed000', label: `${ownerName()}:${pull.branch}` },
});

const fullPull = (number, pull) => ({
  ...listItem(number, pull),
  merged: pull.state === 'MERGED',
  mergeable: MERGEABLE[pull.mergeable ?? 'MERGEABLE'],
});

export default ({ model }) => {
  const found = (number) => model.pulls[number];
  return [
    ['GET', /^pulls$/, (match, { query }) => {
      const state = query.get('state') ?? 'open';
      const listed = Object.entries(model.pulls)
        .filter(([, pull]) => (state === 'all' || stateOf(pull) === state) && headMatches(query.get('head'), pull))
        .map(([number, pull]) => listItem(number, pull))
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      return json(listed.slice(0, pageSize(query)));
    }],
    ['GET', /^pulls\/(\d+)$/, ([, number]) => (found(number) ? json(fullPull(number, found(number))) : httpError(404, 'Not Found'))],
    ['GET', /^pulls\/(\d+)\/files$/, ([, number], { query }) => {
      if (!found(number)) return httpError(404, 'Not Found');
      const size = pageSize(query);
      const from = (Number(query.get('page') ?? 1) - 1) * size;
      return json((found(number).files ?? ['docs/x.md']).slice(from, from + size).map((file) => (typeof file === 'string' ? { filename: file, status: 'modified' } : { status: 'renamed', ...file })));
    }],
  ];
};
