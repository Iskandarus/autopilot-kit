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
const BODY_FLAG = /^(?:-f|-F|--raw-field|--field|--input)(?:=|$)/;

/** True when the failed result is GitHub's refusal for a burst of requests or the rate limit. */
export const isBurstRefusal = (result) => !result.ok && !result.timedOut && BURST.test(`${result.stderr}\n${result.stdout}`);

function methodsOf(args) {
  return args.flatMap((arg, at) => {
    const found = METHOD.exec(arg);
    if (!found) return [];
    return [found[1] || args[at + 1] || ''];
  });
}

const readsOnly = (args) => methodsOf(args).every((method) => method.toUpperCase() === 'GET') && !args.some((arg) => BODY_FLAG.test(arg));
const queriesOnly = (args, input) => !/\bmutation\b/i.test(`${args.join('\n')}\n${input ?? ''}`);

/** True when running the gh call twice cannot do its work twice: a read, or a named write that is the same on a repeat. */
export function isRepeatable(args, input = '') {
  const [group, action] = args;
  if (group === 'api') return args.includes('graphql') ? queriesOnly(args, input) : readsOnly(args);
  return REPEATABLE[group]?.includes(action) ?? false;
}
