// Sends one GraphQL document to GitHub with gh and turns every refusal into a thrown Error.

import { run } from '../../shell.mjs';

export function repositoryOf(root) {
  const result = run('gh', ['repo', 'view', '--json', 'owner,name'], { cwd: root });
  if (!result.ok) throw new Error(refusal(result));
  const { owner, name } = JSON.parse(result.stdout);
  return { owner: owner.login ?? owner, name };
}

function refusal(result) {
  const detail = (result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ');
  return `GitHub refused: ${detail}`.slice(0, 300);
}

export function sendGraphql(root, query, variables) {
  const result = run('gh', ['api', 'graphql', '--input', '-'], { cwd: root, input: JSON.stringify({ query, variables }) });
  if (!result.ok) throw new Error(refusal(result));
  const answer = JSON.parse(result.stdout);
  if (answer.errors?.length) throw new Error(`GitHub refused: ${answer.errors.map((error) => error.message).join('; ')}`.slice(0, 300));
  return answer.data;
}

export const isNumber = (text) => /^[1-9]\d*$/.test(text ?? '');

export function splitArguments(args, knownFlags) {
  const flags = args.filter((arg) => arg.startsWith('--'));
  const unknown = flags.find((flag) => !knownFlags.includes(flag));
  return { flags, unknown, positional: args.filter((arg) => !arg.startsWith('--')) };
}
