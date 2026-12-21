import { COMMAND_UNREADABLE, bash, denialReason, powershell, project } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const root = project();

const groups = {
  redirects: [
    ['echo x > out.txt', 'out.txt'],
    ['git log >> kit/l.txt', 'kit/l.txt'],
    ['ls &> out.txt', 'out.txt'],
    ["cat <<'EOF' > kit/a.mjs", 'kit/a.mjs'],
  ],
  files: [
    ['tee kit/a', 'tee'],
    ['sed -i s/a/b/ kit/a.mjs', 'sed'],
    ['rm kit/a.mjs', 'rm'],
    ['mv .scratch/a kit/a', 'mv'],
    ['cp kit/a kit/b', 'cp'],
    ['find . -name x -delete', 'find'],
    ['curl -o a.json http://x', 'curl'],
  ],
  interpreters: [
    ['node -e "1"', 'node -e'],
    ['python -c "1"', 'python -c'],
    ['python - <<EOF', 'python'],
    ['cat x | bash', 'bash'],
  ],
  tools: [
    ['npx prettier --write .', 'prettier'],
    ['eslint --fix .', 'eslint'],
    ['dart format .', 'dart format'],
    ['dart run build_runner build', 'build_runner'],
    ['npm install x', 'npm install'],
    ['flutter pub add x', 'flutter pub add'],
  ],
  git: [
    ['git apply p.patch', 'git apply'],
    ['git restore .', 'git restore'],
    ['git checkout main', 'git checkout'],
    ['git commit -m x', 'git commit'],
    ['git stash', 'git stash'],
    ['git diff --output=d.txt', '--output'],
  ],
  hidden: [
    ['git status && rm kit/a', 'rm'],
    ['(cd kit; touch a)', 'touch'],
    ['echo "$(rm kit/a)"', 'rm'],
    ["bash -c 'rm kit/a'", 'rm'],
    ['cmd /c "del kit\\a"', 'del'],
    ['FOO=1 timeout 5 rm kit/a', 'rm'],
    ['ls | xargs rm', 'rm'],
    ['for f in *; do rm "$f"; done', 'rm'],
    ['cd kit && echo x > .scratch/a', '.scratch/a'],
  ],
};

for (const [group, examples] of Object.entries(groups)) {
  test(`TC-read-only-guard-02 a Bash call that writes outside the open folders is denied naming the command or the target: ${group}`, () => {
    for (const [command, named] of examples) {
      const reason = denialReason(bash(root, command));
      assert.notEqual(reason, COMMAND_UNREADABLE, command);
      assert.ok(reason.includes(named), `${command}: ${reason}`);
    }
  });
}

const POWERSHELL = [
  ['Set-Content kit/a x', 'Set-Content'],
  ["'x' | Out-File kit/a", 'Out-File'],
  ['ri kit/a', 'ri'],
  ["[IO.File]::WriteAllText('kit/a','x')", 'WriteAllText'],
  ['powershell -EncodedCommand AAAA', 'EncodedCommand'],
];

test('TC-read-only-guard-02 a PowerShell call that writes outside the open folders is denied naming the command', () => {
  for (const [command, named] of POWERSHELL) {
    const reason = denialReason(powershell(root, command));
    assert.notEqual(reason, COMMAND_UNREADABLE, command);
    assert.ok(reason.includes(named), `${command}: ${reason}`);
  }
});
