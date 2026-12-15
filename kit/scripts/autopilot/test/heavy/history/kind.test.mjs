import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { kindOf } from '../../../heavy/history/kind.mjs';
import { cli } from '../run/cli.mjs';
import { runLines } from '../../resources/history/lines.mjs';
import { until } from '../run/support.mjs';

const ROOT = 'D:/repo';
const kind = (line, folder = '', given) => {
  const [program, ...args] = line;
  return kindOf({ program, args, cwd: folder ? `${ROOT}/${folder}` : ROOT, root: ROOT, given });
};

test('TC-one-queue-one-history-06 four spellings of one test file run agree on run: node --test kit/a/*', () => {
  assert.deepEqual([
    kind(['node', '--test', 'kit/a/x.test.mjs']),
    kind(['node', '--test', '--test-reporter=spec', '.\\kit\\a\\y.test.mjs']),
    kind(['C:\\Program Files\\nodejs\\node.exe', '--test', 'kit/a/*.test.mjs']),
    kind(['node', '--test', 'a/x.test.mjs'], 'kit'),
  ], Array(4).fill('run: node --test kit/a/*'));
});

test('TC-one-queue-one-history-06 a glob through ** covers the folder before it', () => {
  assert.equal(kind(['node', '--test', 'kit/scripts/**/*.test.mjs']), 'run: node --test kit/scripts/**');
});

test('TC-one-queue-one-history-06 a batch file in a subfolder keeps its words and its folder and drops an option with its value', () => {
  assert.equal(kind(['flutter.bat', 'test', '--concurrency', '4', 'test/post/'], 'app'), 'run: flutter test app/test/post/**');
  assert.equal(kind(['flutter', 'analyze'], 'app'), 'run: flutter analyze app/**');
});

test('TC-one-queue-one-history-06 the option after the program stays and the value of a later one is left out', () => {
  assert.equal(kind(['python', '-m', 'pytest', '--token', 'abc', 'tests/unit/']), 'run: python -m pytest tests/unit/**');
});

test('TC-one-queue-one-history-06 a script right after its interpreter keeps its own name', () => {
  assert.equal(kind(['node', '.scratch/mutate.mjs', '3']), 'run: node .scratch/mutate.mjs');
});

test('TC-one-queue-one-history-06 a shell with a command text has no kind unless --kind names one', () => {
  assert.equal(kind(['bash', '-c', 'cd app && flutter test']), null);
  assert.equal(kind(['bash', '-c', 'cd app && flutter test'], '', 'looks suite'), 'run: looks suite');
  assert.equal(kind(['cmd.exe', '/d', '/s', '/c', 'flutter test']), null);
  assert.equal(kind(['powershell', '-Command', 'flutter test']), null);
});

test('TC-one-queue-one-history-06 the command text of an interpreter gives no kind unless --kind names one', () => {
  const lines = [['node', '-e', '1'], ['node', '-p', 'process.env.TOKEN'], ['node', '--eval', "require('./a/b')"], ['node', '--print=1+1'], ['python', '-c', 'print(1)'], ['python3.12', '-Bc', 'print(1)'], ['ruby', '-e', 'puts 1'], ['perl', '-ne', 'print'], ['perl', '-E', 'say 1']];
  assert.deepEqual(lines.map((line) => kind(line)), Array(lines.length).fill(null));
  assert.equal(kind(['node', '-e', '1'], '', 'eval probe'), 'run: eval probe');
});

test('TC-one-queue-one-history-06 a leading word is kept only when it looks like a name', () => {
  assert.equal(kind(['curl', '-H', 'Authorization: Bearer abc', 'https://example.test/api']), 'run: curl -H **');
  assert.equal(kind(['tool', 'say hi', 'sub']), 'run: tool **');
  assert.equal(kind(['gh', 'pr', 'view', '7']), 'run: gh pr view 7 **');
});

test('TC-one-queue-one-history-06 the word after a long option is its value and never a folder', () => {
  assert.equal(kind(['python', '-m', 'pytest', '--token', 'a/b', 'tests/unit/']), 'run: python -m pytest tests/unit/**');
  assert.equal(kind(['tool', '--token', 'abc']), 'run: tool --token **');
});

test('TC-one-queue-one-history-06 the word after any option is its value and a setting is never a folder', () => {
  assert.equal(kind(['curl', '-u', 'user:pa/ss', 'https://example.test/api']), 'run: curl -u **');
  assert.equal(kind(['curl', '-s', '-o', 'out/a.json', 'https://example.test/api']), 'run: curl -s **');
  assert.equal(kind(['msbuild', '/p:Out=bin/x', 'app/x.sln']), 'run: msbuild app/*');
  assert.equal(kind(['node', 'C:/repo/x.mjs']), 'run: node C:/repo/x.mjs');
});

test('TC-one-queue-one-history-06 the command text of bun, tsx and deno eval gives no kind', () => {
  const lines = [['bun', '-e', '1'], ['bun', '--print', '1'], ['tsx', '-p', '1'], ['tsx', '--eval=1'], ['deno', 'eval', '1']];
  assert.deepEqual(lines.map((line) => kind(line)), Array(lines.length).fill(null));
});

const SECRET = 's3cr3t';

test('TC-one-queue-one-history-06 Windows PowerShell running a file has a kind with no value of an option', () => {
  assert.equal(kind(['powershell', '-File', 'x.ps1', '-Token', `${SECRET}/x`]), 'run: powershell -F *');
  assert.equal(kind(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-file:', 'deploy.ps1', '-Token', SECRET]), 'run: powershell -N **');
});

test('TC-kind-cmd-r-powershell-switch-04 Windows PowerShell keeps a kind with each option that takes a value before -File', () => {
  assert.equal(kind(['powershell', '-ep', 'Bypass', '-File', 'x.ps1']), 'run: powershell -e Bypass **');
  assert.equal(kind(['powershell', '-ExecutionPolicy', 'Bypass', '-file:', 'deploy.ps1']), 'run: powershell -E Bypass **');
  const line = ['powershell', '-NoProfile', '-WindowStyle', 'Hidden', '-Version', '5.1', '-PSConsoleFile', 'c.psc1', '-InputFormat', 'Text', '-OutputFormat', 'Text', '-ConfigurationName', 'x', '-File', 'x.ps1', '-Token', SECRET];
  assert.equal(kind(line), 'run: powershell -N **');
});

test('TC-kind-cmd-r-powershell-switch-05: the agreed PowerShell examples keep their kind', () => {
  assert.equal(kind(['powershell', '-File', 'x.ps1', '-Token', `${SECRET}/x`]), 'run: powershell -F *');
  assert.equal(kind(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-file:', 'deploy.ps1', '-Token', SECRET]), 'run: powershell -N **');
});

const withSecrets = [
  ['a long option', ['python', '-m', 'pytest', '--token', 'abc', 'tests/unit/'], 'abc', 'run: python -m pytest tests/unit/**'],
  ['a long option with a path in its value', ['python', '-m', 'pytest', '--token', `${SECRET}/x`, 'tests/unit/'], SECRET, 'run: python -m pytest tests/unit/**'],
  ['a header after a short option', ['curl', '-H', `Authorization: Bearer ${SECRET}`, 'https://example.test/api'], SECRET, 'run: curl -H **'],
  ['node -e', ['node', '-e', `fetch('https://example.test/${SECRET}/a.json')`], SECRET, undefined],
  ['python -c', ['python', '-c', `print('${SECRET}')`], SECRET, undefined],
  ['a header with a path after a short option', ['curl', '-s', '-H', `X-Token: ${SECRET}/x`, 'https://example.test/api'], SECRET, 'run: curl -s **'],
  ['a plain value after a short option', ['curl', '-H', SECRET], SECRET, 'run: curl -H **'],
  ['a path value after the first long option', ['tool', '--token', `${SECRET}/x`], SECRET, 'run: tool --token **'],
  ['a variable given with =', ['make', 'deploy', `TOKEN=${SECRET}/x`], SECRET, 'run: make deploy **'],
  ['a property given with a slash option', ['msbuild', `/p:Token=${SECRET}`, 'x.sln'], SECRET, 'run: msbuild *'],
  ['tsx -e', ['tsx', '-e', `console.log('${SECRET}/x')`], SECRET, undefined],
  ['a value glued to the first short option', ['mysql', `-p${SECRET}`, 'db'], SECRET, 'run: mysql -p **'],
  ['a header glued to the first short option', ['curl', `-HX-Token:${SECRET}`, 'https://example.test/api'], SECRET, 'run: curl -H **'],
  ['a value after : of the first long option', ['tool', `--token:${SECRET}/x`], SECRET, 'run: tool --token **'],
  ['a value after : of the first short option', ['tool', `-t:${SECRET}`], SECRET, 'run: tool -t **'],
  ['a command text glued to cmd /c', ['cmd', `/cecho ${SECRET}`], SECRET, undefined],
  ['a command text after a later cmd /k glued to it', ['cmd.exe', '/d', `/ktool ${SECRET}/x`], SECRET, undefined],
  ['a command text after a shortened -Command of PowerShell', ['pwsh', '-com', `echo ${SECRET}/x`], SECRET, undefined],
  ['an encoded command after -enc of PowerShell', ['powershell', '-enc', SECRET], SECRET, undefined],
  ['deno eval after a global option', ['deno', '-q', 'eval', `console.log('${SECRET}/x')`], SECRET, undefined],
  ['a variable given in place of the program', [`TOKEN=${SECRET}`, 'node', 'x.mjs'], SECRET, undefined],
  ['a command text of Windows PowerShell after an option and no -File', ['powershell', '-NoProfile', `& ./deploy.ps1 -Token ${SECRET}`], SECRET, undefined],
  ['the words of Windows PowerShell with no -File', ['powershell', 'echo', SECRET], SECRET, undefined],
  ['a command text of Windows PowerShell with no option', ['powershell', `echo ${SECRET}/x`], SECRET, undefined],
  ['a -File of Windows PowerShell after its command text', ['powershell', `echo ${SECRET}/x`, '-File'], SECRET, undefined],
  ['a command text after cmd /c glued to an earlier switch', ['cmd', '/q/c', `echo ${SECRET}/x`], SECRET, undefined],
  ['a command text after cmd /c glued to a switch with a value', ['cmd', '/v:on/c', `echo ${SECRET}/x`], SECRET, undefined],
  ['a command text after -Command: of PowerShell', ['pwsh', '-Command:', `echo ${SECRET}/x`], SECRET, undefined],
];

for (const [name, line, secret, expected] of withSecrets) {
  test(`TC-one-queue-one-history-06 no value of an option gets into a run line of resources run: ${name}`, async () => {
    const run = cli(['run', 'cpu', '--holder', 'kinds', '--', ...line]);
    const running = run.run();
    await until(() => run.child.listenerCount('exit') > 0, 'the start of the command');
    run.child.emit('exit', 0);
    assert.equal(await running, 0);
    const lines = runLines(run.dir);
    assert.deepEqual(lines.map(({ event, kind: named }) => [event, named]), [['started', expected], ['finished', expected]]);
    assert.equal(JSON.stringify(lines).includes(secret), false);
    assert.equal('command' in lines[1], false);
  });
}

const withSecretsAfterSwitch = [
  ['a command text after cmd /r, the same as /c', ['cmd', '/r', `echo ${SECRET}/x`], SECRET, undefined],
  ['a command text after cmd /d/r glued', ['cmd', '/d/r', `echo ${SECRET}/x`], SECRET, undefined],
  ['a command text glued to cmd /r', ['cmd', `/recho ${SECRET}/x`], SECRET, undefined],
  ['a command text after cmd.exe /D /R in capitals', ['cmd.exe', '/D', '/R', `echo ${SECRET}/x`], SECRET, undefined],
  ['a command text after a switch before -File of Windows PowerShell', ['powershell', '-NoProfile', `echo ${SECRET}/x`, '-File', 'x.ps1'], SECRET, undefined],
  ['a command text after -NonInteractive before -File of powershell.exe', ['powershell.exe', '-NonInteractive', `echo ${SECRET}/x`, '-File', 'x.ps1'], SECRET, undefined],
  ['a stray word after the value of -ExecutionPolicy before -File', ['powershell', '-ExecutionPolicy', 'Bypass', `echo ${SECRET}/x`, '-File', 'x.ps1'], SECRET, undefined],
  ['a word after an option of Windows PowerShell that is not listed', ['powershell', '-Foo', SECRET, '-File', 'x.ps1'], SECRET, undefined],
  ['a word after -NoLogo before -File', ['powershell', '-NoLogo', SECRET, '-File', 'x.ps1'], SECRET, undefined],
];

for (const [name, line, secret, expected] of withSecretsAfterSwitch) {
  test(`TC-kind-cmd-r-powershell-switch-01, TC-kind-cmd-r-powershell-switch-02, TC-kind-cmd-r-powershell-switch-03: no value of an option gets into a run line of resources run: ${name}`, async () => {
    const run = cli(['run', 'cpu', '--holder', 'kinds', '--', ...line]);
    const running = run.run();
    await until(() => run.child.listenerCount('exit') > 0, 'the start of the command');
    run.child.emit('exit', 0);
    assert.equal(await running, 0);
    const lines = runLines(run.dir);
    assert.deepEqual(lines.map(({ event, kind: named }) => [event, named]), [['started', expected], ['finished', expected]]);
    assert.equal(JSON.stringify(lines).includes(secret), false);
    assert.equal('command' in lines[1], false);
  });
}

test('TC-one-queue-one-history-06 --kind names the kind of a shell command in its run lines', async () => {
  const run = cli(['run', 'cpu', '--holder', 'kinds', '--kind', 'looks suite', '--', 'bash', '-c', 'cd app && flutter test']);
  const running = run.run();
  await until(() => run.child.listenerCount('exit') > 0, 'the start of the command');
  run.child.emit('exit', 0);
  assert.equal(await running, 0);
  assert.deepEqual(runLines(run.dir).map(({ kind: named }) => named), ['run: looks suite', 'run: looks suite']);
});

test('TC-kind-cmd-r-powershell-switch-06 the kind paragraph of resources.md names the PowerShell commands that get a kind', () => {
  const doc = readFileSync(new URL('../../../../../.claude/skills/autopilot/references/resources.md', import.meta.url), 'utf8');
  const paragraph = doc.split('\n').find((line) => line.startsWith('- **The kind.**'));
  for (const word of ['cmd /r', '-ExecutionPolicy', '-ep', '-WindowStyle', '-Version', '-PSConsoleFile', '-InputFormat', '-OutputFormat', '-ConfigurationName', 'with no `-File` after its options alone']) assert.ok(paragraph.includes(word), word);
});
