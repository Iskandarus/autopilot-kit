// A real temporary repository with a bare origin and a pull request 412 on a branch, for the verdict step and the read of its comments.

import '../../support/sandbox.mjs';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn, makeRepo } from '../../clean/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

export const PR = 412;
export const BRANCH = 'docs/fix-release-steps';
export const DIFFERS = 'the change differs from the reviewed one: review it again';

export function pullRequest() {
  const repos = makeRepo();
  const { root } = repos;
  const origin = join(repos.base, 'origin.git');
  gitIn(root, 'init', '-q', '--bare', origin);
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'push', '-q', 'origin', 'main');
  gitIn(root, 'checkout', '-q', '-b', BRANCH);
  const write = (name, text) => writeFileSync(join(root, name), text);
  const commit = (message) => {
    gitIn(root, 'add', '.');
    gitIn(root, 'commit', '-q', '-m', message);
    return gitIn(root, 'rev-parse', 'HEAD');
  };
  write('notes.txt', 'one\n');
  const github = fakeGitHub({ realGit: true, pulls: { [PR]: { branch: BRANCH, head: commit('Add notes') } } });

  return {
    repos,
    github,
    write,
    commit,
    headIs: (sha) => { github.pulls[PR].head = sha; },
    say: (body, more = {}) => github.comments.push({ issue: PR, body, text: body, ...more }),
    posted: () => github.comments.filter((comment) => comment.issue === PR),
    patchOf: (head) => execFileSync('git', ['patch-id', '--verbatim'], { cwd: root, input: `${gitIn(root, 'diff', `refs/remotes/origin/main...${head}`)}\n`, encoding: 'utf8' }).split(/\s+/)[0],
    advanceOrigin(sha) {
      gitIn(root, 'push', '-q', 'origin', `${sha}:refs/heads/side`);
      gitIn(origin, 'update-ref', 'refs/heads/main', sha);
      gitIn(origin, 'update-ref', '-d', 'refs/heads/side');
    },
    breakOrigin: () => gitIn(root, 'remote', 'set-url', 'origin', join(repos.base, 'gone.git')),
  };
}
