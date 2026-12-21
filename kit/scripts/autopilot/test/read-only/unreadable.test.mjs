import { COMMAND_UNREADABLE, INPUT_UNREADABLE, bash, denialReason, hookInput, project, runGuard } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const root = project();

const INPUTS = [
  ['empty stdin', ''],
  ['not json', 'not json'],
  ['{}', '{}'],
  ['a Write with no file_path', hookInput(root, 'Write', { content: 'x' })],
  ['a Bash with no command', hookInput(root, 'Bash', { description: 'x' })],
];

for (const [name, stdin] of INPUTS) {
  test(`TC-read-only-guard-04 input the guard cannot read is denied with exit 0: ${name}`, () => {
    const result = runGuard(stdin);

    assert.equal(result.code, 0, result.stderr);
    assert.equal(denialReason(result.stdout), INPUT_UNREADABLE);
  });
}

test('TC-read-only-guard-04 a command the guard cannot read is denied with exit 0', () => {
  for (const command of ['echo "abc', 'echo $(ls', '$TOOL kit/a', 'bash -c "$CMD"']) {
    const result = runGuard(hookInput(root, 'Bash', { command }));

    assert.equal(result.code, 0, result.stderr);
    assert.equal(denialReason(result.stdout), COMMAND_UNREADABLE, command);
  }
});

test('TC-read-only-guard-04 a target the guard cannot read counts as outside and is denied', () => {
  for (const [command, named] of [['rm "$DIR/a"', 'rm'], ['echo x > "$OUT"', '$OUT']]) {
    const reason = denialReason(bash(root, command));
    assert.notEqual(reason, COMMAND_UNREADABLE, command);
    assert.ok(reason.includes(named), `${command}: ${reason}`);
  }
});

test('TC-read-only-guard-04 a launcher parameter the guard cannot name, or one it cannot tell apart, makes the command unreadable', () => {
  for (const command of ['powershell -Bogus x -c Remove-Item kit/a', 'pwsh -in x -c Remove-Item kit/a', 'cmd /s//c del kit\\a', 'cmd /q/ del kit\\a']) assert.equal(denialReason(bash(root, command)), COMMAND_UNREADABLE, command);
});

test('TC-read-only-guard-last-limits-01 a launcher whose parameters end in a dynamic word is denied as unreadable', () => {
  for (const command of ['pwsh $X Remove-Item kit/a', 'pwsh -NoLogo $X Remove-Item kit/a', 'powershell $X Remove-Item kit/a']) assert.equal(denialReason(bash(root, command)), COMMAND_UNREADABLE, command);
});
