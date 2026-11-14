// Real repositories for the qa-folder step: a bare origin, a main folder pushed to it, and a runner that records everything but git.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { replaceRunner, systemRun } from '../../../shell.mjs';
import { TEMP } from '../../support/sandbox.mjs';

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const LOCAL_CONFIG = [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']];

export function commitIn(folder, file, text, message = `Change ${file}`) {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), text);
  gitIn(folder, 'add', file);
  gitIn(folder, 'commit', '-q', '-m', message);
  return gitIn(folder, 'rev-parse', 'HEAD');
}

export function qaRepos() {
  const base = mkdtempSync(join(TEMP, 'qa-'));
  const origin = join(base, 'origin.git');
  const root = join(base, 'main');
  const hooks = join(base, 'no-hooks');
  mkdirSync(root);
  mkdirSync(hooks);
  gitIn(base, 'init', '-q', '--bare', origin);
  gitIn(origin, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of [...LOCAL_CONFIG, ['core.hooksPath', hooks]]) gitIn(root, 'config', key, value);
  writeFileSync(join(root, '.gitignore'), 'build/\n.dart_tool/\n*.so\napp/dart_defines.json\n');
  gitIn(root, 'add', '.gitignore');
  gitIn(root, 'commit', '-q', '-m', 'Ignore');
  commitIn(root, 'app/pubspec.yaml', 'name: demo\n');
  commitIn(root, 'app/pubspec.lock', 'packages: {}\n');
  const first = commitIn(root, 'app/lib/main.dart', 'void main() {}\n');
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'push', '-q', 'origin', 'main');
  gitIn(root, 'fetch', '-q', 'origin');
  writeFileSync(join(root, 'app', 'dart_defines.json'), '{}');
  const jni = join(root, 'app', 'android', 'app', 'src', 'main', 'jniLibs', 'x86_64');
  mkdirSync(jni, { recursive: true });
  writeFileSync(join(jni, 'libtdjson.so'), 'so');
  return { base, origin, root, first };
}

/** Moves main on origin by one commit, as another merge would. */
export function advance(repos, file, text) {
  const head = commitIn(repos.root, file, text);
  gitIn(repos.root, 'push', '-q', 'origin', 'main');
  return head;
}

/** Sends git to the system and records every other command as one line with its folder; `fails(line)` makes one fail. */
export function recordCommands(fails = () => false) {
  const calls = [];
  replaceRunner((command, args, options = {}) => {
    if (command === 'git') return systemRun(command, args, options);
    const line = [command, ...args].join(' ');
    calls.push({ line, cwd: options.cwd, env: options.env });
    const failed = fails(line);
    return { ok: !failed, status: failed ? 1 : 0, timedOut: false, stdout: '', stderr: failed ? 'boom' : '' };
  });
  return calls;
}
