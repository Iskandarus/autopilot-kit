// The change and the moves of main that the tests of a kept or a lost pass share, and the patch id older kits recorded.

import { execFileSync } from 'node:child_process';

export const FILE = 'long.txt';

const LINES = Array.from({ length: 40 }, (_, at) => `line ${at}`);

const textOf = (lines) => `${lines.join('\n')}\n`;

export const ON_MAIN = textOf(LINES);
export const CHANGED = textOf(LINES.with(20, 'changed 20'));

export const MOVES = [
  { name: 'another file changed', file: 'other.txt', content: 'other\n' },
  { name: '5 lines added above the change in the same file', file: FILE, content: textOf(['a', 'b', 'c', 'd', 'e', ...LINES]) },
  { name: 'a line 10 lines above the change indented', file: FILE, content: textOf(LINES.with(10, '  line 10')) },
];

/** The id of the change at `head` that kits before `--verbatim` recorded. */
export function oldPatchId(folder, head) {
  const input = execFileSync('git', ['diff', `refs/remotes/origin/main...${head}`], { cwd: folder });
  return execFileSync('git', ['patch-id', '--stable'], { cwd: folder, input, encoding: 'utf8' }).split(' ')[0];
}
