// The fake's REST lists a read step asks for: the tags, the milestones and the comments of a pull request from model.lists keyed by the endpoint without its repository prefix, and the rate limit.

import { json } from '../answers.mjs';

export default ({ model }) => [
  ['GET', /^(tags|milestones|pulls\/\d+\/comments)$/, ([path]) => json(model.lists?.[path] ?? [])],
];
