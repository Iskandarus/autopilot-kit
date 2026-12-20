import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { keptWords } from '../../../../resources/secrets/words.mjs';
import { wrapRunner } from '../../../../shell.mjs';
import { bareWithWorktree, folder, gitElsewhere, project, submodule, worktreeOf } from './support.mjs';

const ENV = { A: 's3cret', B: 'other-s3cret' };
const WORDS = ['psql', '--a=s3cret', '--b=other-s3cret'];
const A = { variables: ['A'] };
const B = { variables: ['B'] };
const BROKEN = { text: '{ "secretVariables": ["A"' };
const A_HIDDEN = 'psql --a=<hidden> --b=other-<hidden>';
const BOTH_HIDDEN = 'psql --a=<hidden> --b=<hidden>';
const CLOSED = 'psql <hidden>';

const kept = (path) => keptWords(path, ENV).command(WORDS);

const LAYOUTS = [
  { name: 'a submodule that names them', at: () => submodule(A), want: A_HIDDEN },
  { name: 'a submodule of a project that names them', at: () => submodule({}, A), want: A_HIDDEN },
  { name: 'a submodule that names some, of a project that names others', at: () => submodule(A, B), want: BOTH_HIDDEN },
  { name: 'a submodule of a submodule of a project that names them', at: () => submodule({}, {}, submodule({}, A)), want: A_HIDDEN },
  { name: 'a worktree of a submodule of a project that names them', at: () => worktreeOf(submodule({}, A)), want: A_HIDDEN },
  { name: 'a submodule of a project whose file is not JSON', at: () => submodule(A, BROKEN), want: CLOSED },
  { name: 'a submodule whose file is not JSON', at: () => submodule(BROKEN, A), want: CLOSED },
  { name: 'a repository whose git folder lies elsewhere', at: () => gitElsewhere(A), want: A_HIDDEN },
  { name: 'a repository whose git folder is a .git elsewhere', at: () => gitElsewhere(A, '.git'), want: A_HIDDEN },
  { name: 'a worktree of a repository whose git folder lies elsewhere', at: () => worktreeOf(gitElsewhere(A)), want: A_HIDDEN },
  { name: 'a worktree of a bare repository', at: () => bareWithWorktree(A).worktree, want: A_HIDDEN },
  { name: 'a worktree of a bare repository named .git', at: () => bareWithWorktree(A, '.git').worktree, want: A_HIDDEN },
  { name: 'a bare repository, which shows no file', at: () => bareWithWorktree(A).bare, want: CLOSED },
];

for (const { name, at, want } of LAYOUTS) {
  test(`the secret names are found in ${name}`, () => assert.equal(kept(at()), want));
}

for (const { name, at } of [{ name: 'a submodule', at: () => submodule({}) }, { name: 'a repository whose git folder lies elsewhere', at: () => gitElsewhere({}) }]) {
  test(`${name} with no configuration keeps its words and its kinds`, () => {
    const words = keptWords(at(), ENV);
    assert.deepEqual([words.command(WORDS), words.kind(() => 'run: psql **')], [WORDS.join(' '), 'run: psql **']);
  });
}

for (const { name, at } of [{ name: 'a main folder', at: (root) => root }, { name: 'a worktree', at: worktreeOf }]) {
  test(`the secret names of ${name} of the usual layout take one question to git`, () => {
    const path = at(project(A));
    const questions = [];
    const unwrap = wrapRunner((next, command, args, options) => {
      questions.push(args);
      return next(command, args, options);
    });
    try {
      assert.equal(kept(path), A_HIDDEN);
    } finally {
      unwrap();
    }
    assert.equal(questions.length, 1);
  });
}

/** A folder outside every repository that is not there: on a drive that is not there either where the computer has drives. */
function nowhere() {
  if (resolve('/') === '/') return join(folder('plain'), 'not', 'there');
  return join([...'QRSTUVWXYZ'].map((letter) => `${letter}:/`).find((path) => !existsSync(path)), 'work');
}

test('a folder that is not there takes no names from the folder of the process', () => {
  const path = nowhere();
  const before = process.cwd();
  process.chdir(project(A));
  try {
    assert.equal(kept(path), WORDS.join(' '));
  } finally {
    process.chdir(before);
  }
});

test('a repository git cannot read leaves the program and <hidden>', () => {
  const broken = folder('broken');
  mkdirSync(join(broken, '.git'));
  assert.equal(kept(broken), CLOSED);
});
