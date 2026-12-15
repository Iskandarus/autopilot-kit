// The allow-list of the step `read`: the addresses of the project's own repository a GET may reach; any other address stays closed until it is listed here.

import { config } from '../config/active.mjs';

const NUMBER = '[1-9]\\d*';
const SEGMENT = '[A-Za-z0-9_.-]+';
const PATH = `${SEGMENT}(?:/${SEGMENT})*`;

const OPEN_TAILS = [
  'issues', `issues/${NUMBER}`, `issues/${NUMBER}/(?:comments|events|timeline|labels)`, 'issues/comments',
  'pulls', `pulls/${NUMBER}`, `pulls/${NUMBER}/(?:comments|reviews|files|commits)`,
  'tags', 'releases', 'milestones', 'labels', 'branches',
  `compare/${PATH}`,
  'commits', `commits/${SEGMENT}`, `commits/${SEGMENT}/(?:status|check-runs)`,
  `git/ref/${PATH}`, `git/matching-refs/${PATH}`,
  `contents/${PATH}`,
  'actions/runs', `actions/runs/${NUMBER}`, `actions/runs/${NUMBER}/jobs`, 'actions/workflows',
];

const OPEN = new RegExp(`^(?:${OPEN_TAILS.join('|')})$`);
const HAS_DOT_SEGMENT = /(?:^|\/)\.+(?:\/|$)/;
const REPOSITORY_PREFIX = /^repos\/([^/]+)\/([^/]+)\/(.+)$/;

const closed = (endpoint) => `read refuses "${endpoint}": it is not a readable address of this repository.`;

/** The reason a GET of `endpoint` is refused, or null when it is an open address of the project's own repository. */
export function endpointRefusal(endpoint) {
  if (endpoint.includes('?')) return `read refuses "${endpoint}": put query parameters in --param, not in the endpoint.`;
  if (endpoint === 'rate_limit') return null;
  const parts = REPOSITORY_PREFIX.exec(endpoint);
  if (!parts || HAS_DOT_SEGMENT.test(endpoint)) return closed(endpoint);
  const own = ['{owner}/{repo}', config().repository].includes(`${parts[1]}/${parts[2]}`);
  if (!own) return `read refuses "${endpoint}": it reads only the repository of the project.`;
  return OPEN.test(parts[3]) ? null : closed(endpoint);
}
