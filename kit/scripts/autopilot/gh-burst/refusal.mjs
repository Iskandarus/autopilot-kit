// Tells a refusal of GitHub for a burst or the rate limit from any other failure, and a write that is the same on a repeat from one that is not.

const BURST = /rate limit|submitted too quickly/i;
const NOT_REPEATABLE = { issue: ['comment', 'create'], pr: ['create', 'comment'] };
const POST = /^(-X|--method)=?POST$/i;

/** True when the failed result is GitHub's refusal for a burst of requests or the rate limit. */
export const isBurstRefusal = (result) => !result.ok && !result.timedOut && BURST.test(`${result.stderr}\n${result.stdout}`);

function postsByMethod(args) {
  return args.some((arg, at) => POST.test(arg) || (/^(-X|--method)$/.test(arg) && /^POST$/i.test(args[at + 1] ?? '')));
}

/** True when running the gh call twice cannot do its work twice. */
export function isRepeatable(args, input = '') {
  const [group, action] = args;
  if (NOT_REPEATABLE[group]?.includes(action)) return false;
  if (group !== 'api') return true;
  if (postsByMethod(args)) return false;
  return !(args.includes('graphql') && /\bmutation\b/.test(`${args.join('\n')}\n${input ?? ''}`));
}
