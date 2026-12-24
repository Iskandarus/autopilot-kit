// The change of a commit against origin/main, path by path with its lines.

import { run } from '../shell.mjs';
import { changedLinesArgs, diffEnvironment } from './args.mjs';

/** Each path the change of `head` touches with its added and deleted lines, null for a binary file; throws when git cannot read it. */
export function changeOf(root, head) {
  const listed = run('git', changedLinesArgs(`refs/remotes/origin/main...${head}`), { cwd: root, env: diffEnvironment() });
  if (!listed.ok) throw new Error(`The change of ${head} cannot be read here: ${listed.stderr.trim()}. Fetch it and call again.`);
  return listed.stdout.split('\0').filter(Boolean).map((record) => {
    const [added, deleted, ...path] = record.split('\t');
    return { path: path.join('\t'), lines: added === '-' ? null : Number(added) + Number(deleted) };
  });
}
