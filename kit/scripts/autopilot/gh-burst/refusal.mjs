// Tells a refusal of GitHub for a burst or the rate limit from any other failure, and a call that is the same on a repeat from one that is not.

const BURST = /API rate limit|secondary rate limit|rate limit exceeded|was submitted too quickly|abuse detection/i;
const REPEATABLE = {
  issue: ['view', 'list', 'status', 'edit', 'close', 'reopen'],
  pr: ['view', 'list', 'status', 'checks', 'diff'],
  project: ['view', 'list', 'field-list', 'item-list', 'item-edit', 'item-add'],
  repo: ['view', 'list'],
  run: ['view', 'list'],
  label: ['list'],
  auth: ['status'],
};
const METHOD = /^(?:-X|--method)=?(.*)$/i;
const BODY_FLAG = /^(?:-[fF]|--raw-field|--field|--input)/;
const INPUT_FLAG = /^--input/;
const SAME_ON_REPEAT = [
  ['POST', /^repos\/[^/]+\/[^/]+\/issues\/\d+\/labels$/],
  ['DELETE', /^repos\/[^/]+\/[^/]+\/issues\/\d+\/labels\/[^/?]+$/],
  ['PATCH', /^(?:users|orgs)\/[^/]+\/projectsV2\/\d+\/items\/\d+$/],
];

/** True when the failed result is GitHub's refusal for a burst of requests or the rate limit. */
export const isBurstRefusal = (result) => !result.ok && !result.timedOut && BURST.test(`${result.stderr}\n${result.stdout}`);

function methodsOf(args) {
  return args.flatMap((arg, at) => {
    const found = METHOD.exec(arg);
    if (!found) return [];
    return [found[1] || args[at + 1] || ''];
  });
}

/** A GET: with the method named GET its -f and -F fields are query parameters, with none named they make gh send a POST. */
function readsOnly(args) {
  const methods = methodsOf(args).map((method) => method.toUpperCase());
  if (!methods.every((method) => method === 'GET')) return false;
  const sendsBody = methods.length > 0 ? INPUT_FLAG : BODY_FLAG;
  return !args.some((arg) => sendsBody.test(arg));
}

function sameOnRepeat(args) {
  const methods = methodsOf(args).map((method) => method.toUpperCase());
  const endpoint = args.find((arg) => /^(?:repos|users|orgs)\//.test(arg)) ?? '';
  return methods.length === 1 && SAME_ON_REPEAT.some(([method, path]) => method === methods[0] && path.test(endpoint));
}

const queriesOnly = (args, input) => !/\bmutation\b/i.test(`${args.join('\n')}\n${input ?? ''}`);

/** True when running the gh call twice cannot do its work twice: a read, or a named write or REST endpoint that is the same on a repeat. */
export function isRepeatable(args, input = '') {
  const [group, action] = args;
  if (group === 'api') return args.includes('graphql') ? queriesOnly(args, input) : readsOnly(args) || sameOnRepeat(args);
  return REPEATABLE[group]?.includes(action) ?? false;
}
