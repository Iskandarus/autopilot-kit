import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { sameContent } from '../../../kit/project.mjs';
import { writeFiles } from '../../config/support.mjs';
import { KIT_V1, commitAll, kit, kitSource, read, run, sha256 } from '../support.mjs';
import { GATES, NEXT, SKILL, blocked, covered, documentOf, edit, editWithTheOldTime, installedProject, linesOf, runUnchanged, statusIsClean, uncommittedCause } from './fixture.mjs';

const source = kitSource();
const NEXT_FOLDER = 'scripts/autopilot/run';
const OWN_NEXT = 'export const next = "own";\n';
const SKILL_COVERED = covered(SKILL, 'edited', 'replaced');

const withFlag = (flag) => (root) => {
  run(['update-index', flag, GATES], root);
  edit(root, GATES);
};

function ignoredNext(root) {
  appendFileSync(join(root, '.gitignore'), `${NEXT_FOLDER}/\n`);
  commitAll(root, 'ignore the folder');
  writeFiles(root, { [NEXT]: OWN_NEXT });
}

function editedBesideARename(root) {
  writeFiles(root, { 'Rules.md': '# The rules of the project\n' });
  commitAll(root, 'add the rules');
  const renamed = 'scripts/autopilot/a.md';
  renameSync(join(root, 'Rules.md'), join(root, renamed));
  run(['add', '--intent-to-add', renamed], root);
  edit(root, GATES);
  assert.ok(run(['status', '--porcelain=v1', '-z'], root).includes(` R ${renamed}\0Rules.md\0 M ${GATES}\0`));
}

function editedPastACleanFilter(root) {
  const script = join(root, '.git/without-local.mjs').replaceAll('\\', '/');
  writeFileSync(script, "import { readFileSync } from 'node:fs';\nprocess.stdout.write(String(readFileSync(0)).replace(/^.*local.*\\n/gm, ''));\n");
  run(['config', 'filter.without-local.clean', `'${process.execPath.replaceAll('\\', '/')}' '${script}'`], root);
  writeFiles(root, { '.gitattributes': `${GATES} filter=without-local\n` });
  commitAll(root, 'keep local lines out of git');
  edit(root, GATES);
  run(['add', GATES], root);
  statusIsClean(root);
}

const uncommitted = [
  { name: 'modified', path: GATES, kind: 'edited', arrange: (root) => edit(root, GATES) },
  { name: 'modified and staged', path: GATES, kind: 'edited', arrange: (root) => { edit(root, GATES); run(['add', GATES], root); } },
  { name: 'modified under assume-unchanged', path: GATES, kind: 'edited', arrange: withFlag('--assume-unchanged') },
  { name: 'modified under skip-worktree', path: GATES, kind: 'edited', arrange: withFlag('--skip-worktree') },
  { name: 'modified beside a file renamed in the work tree', path: GATES, kind: 'edited', arrange: editedBesideARename },
  { name: 'modified in a line a clean filter keeps out of git', path: GATES, kind: 'edited', arrange: editedPastACleanFilter },
  { name: 'modified with the size and the time git remembers', path: GATES, kind: 'edited', arrange: (root) => editWithTheOldTime(root, GATES) },
  { name: 'untracked', path: NEXT, kind: 'already-there', arrange: (root) => writeFiles(root, { [NEXT]: OWN_NEXT }) },
  { name: 'ignored by .gitignore', path: NEXT, kind: 'already-there', arrange: ignoredNext },
];

function projectWithSkillEdited() {
  const root = installedProject(source);
  edit(root, SKILL);
  commitAll(root, 'edit a kit file');
  return root;
}

const allowed = ['update', '--ref', 'v2', '--allow-replace', '--json'];

for (const { name, path, kind, arrange } of uncommitted) {
  test(`TC-update-replaces-allowed-04 a file with changes git does not hold refuses an allowed update, the covered file beside it stays too: ${name}`, () => {
    const root = projectWithSkillEdited();
    arrange(root);

    const result = runUnchanged(root, allowed);

    const answer = documentOf(result);
    assert.equal(result.code, 1);
    assert.equal(answer.result, 'refused');
    assert.equal(answer.canReplace, false);
    assert.deepEqual(answer.inTheWay, [blocked(path, kind, 'uncommitted'), SKILL_COVERED].sort((a, b) => (a.path < b.path ? -1 : 1)));
    assert.ok(answer.reasons.includes(uncommittedCause(path)), result.stderr);
    assert.ok(linesOf(result.stderr).includes(`- ${uncommittedCause(path)}`), result.stderr);
  });
}

test('TC-update-replaces-allowed-04 in a project whose .git is gone every edited file refuses an allowed update', () => {
  const root = projectWithSkillEdited();
  edit(root, GATES);
  rmSync(join(root, '.git'), { recursive: true, force: true, maxRetries: 3 });

  const result = runUnchanged(root, allowed, { status: false });

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(GATES, 'edited', 'uncommitted'), blocked(SKILL, 'edited', 'uncommitted')]);
  assert.deepEqual(linesOf(result.stderr).slice(1), [`- ${uncommittedCause(GATES)}`, `- ${uncommittedCause(SKILL)}`]);
});

test('TC-update-replaces-allowed-04 a folder at the path of a new kit file refuses an allowed update', () => {
  const root = projectWithSkillEdited();
  mkdirSync(join(root, NEXT), { recursive: true });

  const result = runUnchanged(root, allowed);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(NEXT, 'already-there', 'not-a-file'), SKILL_COVERED]);
  assert.deepEqual(documentOf(result).reasons, [`${NEXT} is a folder or lies under a file in the project`]);
});

test('TC-update-replaces-allowed-04 a file behind a junction to a folder outside refuses an allowed update, and the outside file keeps its bytes', () => {
  const root = projectWithSkillEdited();
  const outside = mkdtempSync(join(TEMP, 'outside-'));
  writeFiles(outside, { 'next.mjs': OWN_NEXT });
  symlinkSync(outside, join(root, NEXT_FOLDER), 'junction');

  const result = runUnchanged(root, allowed);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(NEXT, 'already-there', 'symlink'), SKILL_COVERED]);
  assert.deepEqual(documentOf(result).reasons, [`${NEXT} lies behind the symlink ${NEXT_FOLDER} in the project`]);
  assert.equal(readFileSync(join(outside, 'next.mjs'), 'utf8'), OWN_NEXT);
});

test('without the permission an uncommitted edit is listed as blocked while the text keeps its line', () => {
  const root = installedProject(source);
  edit(root, GATES);

  const result = runUnchanged(root, ['update', '--ref', 'v2', '--json']);

  assert.deepEqual(documentOf(result).inTheWay, [blocked(GATES, 'edited', 'uncommitted')]);
  assert.equal(documentOf(result).canReplace, false);
  assert.ok(!result.stderr.includes('git does not hold'), result.stderr);
});

test('an uncommitted edit refuses an allowed run at the tag already installed', () => {
  const root = projectWithSkillEdited();
  edit(root, GATES);

  const result = runUnchanged(root, ['update', '--ref', 'v1', '--allow-replace', '--json']);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(GATES, 'edited', 'uncommitted'), SKILL_COVERED]);
});

test('TC-update-replaces-shipped-04 a committed file with a NUL whose CRLF git gives back as LF refuses an allowed update', () => {
  const root = installedProject(source, { '.gitattributes': '*.mjs text eol=lf\n' });
  writeFiles(root, { [NEXT]: 'export const next = "\0";\r\n' });
  commitAll(root, 'a file with a NUL and a CRLF');
  statusIsClean(root);

  const result = runUnchanged(root, allowed);

  assert.equal(result.code, 1);
  assert.deepEqual(documentOf(result).inTheWay, [blocked(NEXT, 'already-there', 'uncommitted')]);
});

test('a file with a NUL whose CRLF a tag shipped as LF is not taken for the text of the tag', () => {
  const lf = Buffer.from('a\0\nb\n');
  const crlf = Buffer.from('a\0\r\nb\r\n');

  assert.equal(sameContent(crlf, sha256(lf)), false);
  assert.equal(sameContent(lf, sha256(lf)), true);
  assert.equal(sameContent(Buffer.from('a\r\nb\r\n'), sha256('a\nb\n')), true);
});

function checkedOutWithCrlf(root) {
  rmSync(join(root, SKILL));
  run(['-c', 'core.autocrlf=true', 'checkout', '--', SKILL], root);
  assert.ok(read(root, SKILL).includes('\r\n'));
}

for (const { name, arrange } of [{ name: 'CRLF where the commit holds LF', arrange: checkedOutWithCrlf }, { name: 'LF where a checkout writes CRLF', arrange: () => {} }]) {
  test(`an allowed update replaces a committed edit whatever its line ends on disk: ${name}`, () => {
    const root = projectWithSkillEdited();
    run(['config', 'core.autocrlf', 'true'], root);
    arrange(root);

    const result = kit(root, ...allowed);

    assert.equal(result.code, 0, result.stdout);
    assert.equal(documentOf(result).replaced[0].path, SKILL);
    assert.equal(read(root, SKILL), KIT_V1[SKILL]);
  });
}
