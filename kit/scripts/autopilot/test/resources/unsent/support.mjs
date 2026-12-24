// The world of the cases of a file the cloud is not sent: the repository of the limit cases with `.scratch/`, `build/` and `.env` ignored, files in them and tracked ones, and the calls of `git check-ignore` caught.

import { join } from 'node:path';
import { wrapRunner } from '../../../shell.mjs';
import { failed, git } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { limitWorld } from '../local-limit/support.mjs';

export const IGNORED = ['.scratch/an.sh', '.scratch/b.test.mjs', '.scratch/e.env', '.scratch/x.dart', 'build/gen.py', 'build/kept.sh', 'build/out.bin', '.env'];

/** The repository of `limitWorld(options)` with the files of the cases, `tracked` ones committed. */
export function unsentWorld(options) {
  const made = limitWorld(options);
  const { root } = made;
  writeFiles(root, { '.gitignore': '.scratch/\nbuild/\n.env\n', 'tools/gen.mjs': '//\n', 'keys/a.sh': 'echo\n', 'api/a.test.mjs': '//\n' });
  writeFiles(root, Object.fromEntries(IGNORED.map((path) => [path, 'x\n'])));
  git(root, 'add', '.gitignore', 'tools/gen.mjs', 'keys/a.sh', 'api/a.test.mjs');
  git(root, 'add', '-f', 'build/kept.sh');
  git(root, 'commit', '-m', 'files of the cases');
  writeFiles(root, { 'tools/new.sh': 'echo\n' });
  return { ...made, scratch: join(root, '.scratch') };
}

/** Catches every `git check-ignore`, answering it with exit `status` instead of running it when one is given; `calls` lists them and `restore` ends the catch. */
export function checkIgnoreCalls({ status } = {}) {
  const calls = [];
  const restore = wrapRunner((next, command, args, options) => {
    if (command !== 'git' || args[0] !== 'check-ignore') return next(command, args, options);
    calls.push(options.input.split('\0').filter(Boolean));
    return status === undefined ? next(command, args, options) : failed(status, 'fatal: faked');
  });
  return { calls, restore };
}
