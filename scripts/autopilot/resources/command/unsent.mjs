// The file a command needs and `run cloud` does not send, git ignoring it or `secretFiles` keeping it: which words of the command are files it reads, and the one question to git.

import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { INTERPRETERS, isCommandText, programName } from '../../heavy/history/kind.mjs';
import { run } from '../../shell.mjs';
import { ownPathspecs } from '../cloud/snapshot.mjs';
import { secretFileMatcher } from '../secrets/files.mjs';

const PRELOAD = ['-r', '--require', '--import', '--loader', '--env-file'];
const NODE_VALUED = [...PRELOAD, '--env-file-if-exists', '-C', '--conditions', '--test-reporter', '--test-reporter-destination', '--test-name-pattern', '--test-skip-pattern', '--test-concurrency'];
const PYTHON_VALUED = ['-W', '-X'];
const SHELL_VALUED = ['--rcfile', '--init-file'];

/** The options of an interpreter whose next word is their value. */
const VALUED = {
  node: NODE_VALUED, bun: NODE_VALUED, tsx: NODE_VALUED,
  python: PYTHON_VALUED, python3: PYTHON_VALUED, py: PYTHON_VALUED,
  bash: SHELL_VALUED, sh: SHELL_VALUED, zsh: SHELL_VALUED,
  ruby: ['-I', '-r'],
};
/** `-o` and `-O` of a shell, alone or last in a cluster such as `-euo`. */
const SHELL_SETTING = { bash: /^-[A-Za-z]*[oO]$/, sh: /^-[A-Za-z]*[oO]$/, zsh: /^-[A-Za-z]*[oO]$/ };
/** The options after which there is no script, beside those that take the command as text. */
const MODULE = /^-[bBdEhiIOPqsSuvVx]*m/;
const NO_SCRIPT = { python: MODULE, python3: MODULE, py: MODULE };
const SUBCOMMANDS = { dart: ['run', 'test'], deno: ['run', 'test'], bun: ['run', 'test'], tsx: ['watch'] };

const isOption = (word) => word.length > 1 && word.startsWith('-');

/** The words of `args` that name a file the interpreter `name` reads, as `{ word, path }`: what it loads first, then its script or every file of `node --test`. */
function readBy(name, args, isFile) {
  const read = [];
  let testing = false;
  let optionsEnded = false;
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at];
    if (!optionsEnded && word === '--') optionsEnded = true;
    else if (!optionsEnded && isOption(word)) {
      if (isCommandText(name, word) || NO_SCRIPT[name]?.test(word)) return read;
      testing ||= name === 'node' && word === '--test';
      const equals = word.indexOf('=');
      const option = equals < 0 ? word : word.slice(0, equals);
      const preload = (name === 'node' || name === 'tsx') && PRELOAD.includes(option);
      if (preload && equals >= 0) read.push({ word, path: word.slice(equals + 1) });
      if (equals < 0 && (VALUED[name]?.includes(word) || SHELL_SETTING[name]?.test(word))) {
        at += 1;
        if (preload && at < args.length) read.push({ word: args[at], path: args[at] });
      }
    } else if (isCommandText(name, word)) return read;
    else if (testing) read.push({ word, path: word });
    else if (!SUBCOMMANDS[name]?.includes(word) || isFile(word)) return [...read, { word, path: word }];
  }
  return read;
}

/** The words of the command `words` that name a file it needs, there or not. */
function neededWords([program, ...args], isFile) {
  const own = /[\\/]/.test(program) ? [{ word: program, path: program }] : [];
  const name = programName(program);
  return name === 'dart' || INTERPRETERS.includes(name) ? [...own, ...readBy(name, args, isFile)] : own;
}

/** The paths of `paths`, read in `folder`, that git ignores and does not track; none when git cannot tell. */
function ignoredBy(folder, paths) {
  const result = run('git', ['check-ignore', '-z', '--stdin'], { cwd: folder, env: ownPathspecs(), input: `${paths.join('\0')}\0` });
  return result.ok ? result.stdout.split('\0') : [];
}

/** `found` with their paths from `root` with `/`, those outside it left out. */
function fromRootOf(root, folder, found) {
  const top = realpathSync.native(root);
  const from = realpathSync.native(folder);
  return found.flatMap((file) => {
    const path = relative(top, resolve(from, file.path));
    return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path) ? [] : [{ ...file, fromRoot: path.split(sep).join('/') }];
  });
}

/** The first word of `words`, run in `folder`, whose file is not sent, as `{ word, secret }`, or null; `projectOf()` answers the `{ root, secretFiles }` of a project that sends to the cloud, else null, and is asked only when a word names a file. */
export function unsentFile(words, folder, projectOf) {
  const isFile = (path) => {
    try {
      return statSync(resolve(folder, path)).isFile();
    } catch {
      return false;
    }
  };
  const found = neededWords(words, isFile).filter(({ path }) => isFile(path));
  const project = found.length > 0 ? projectOf() : null;
  if (!project) return null;
  const files = fromRootOf(project.root, folder, found);
  if (files.length === 0) return null;
  const isSecret = secretFileMatcher(project.secretFiles ?? []);
  const secret = files.find(({ fromRoot }) => isSecret(Buffer.from(fromRoot, 'utf8').toString('latin1')));
  if (secret) return { word: secret.word, secret: true };
  const ignored = ignoredBy(folder, files.map(({ path }) => path));
  const first = files.find(({ path }) => ignored.includes(path));
  return first ? { word: first.word, secret: false } : null;
}

/** Why the run of a file `unsentFile` answered cannot go to the cloud. */
export const unsentText = ({ word, secret }) => `the run cannot go to the cloud: ${word} is a file ${secret ? 'of secretFiles' : 'git ignores'}, which is not sent`;
