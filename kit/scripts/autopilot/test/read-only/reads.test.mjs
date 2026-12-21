import { bash, powershell, project } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const root = project();

const READS = [
  "git log --format='%h > %s'",
  'git diff origin/main...HEAD',
  'git branch --show-current',
  'git stash list',
  'git config user.name',
  'git fetch origin',
  'node --test "kit/**/*.test.mjs" 2>&1 | tail -5',
  "grep '>' a.txt",
  'grep -rn "rm -rf" docs',
  'echo "sed -i"',
  'ls x 2>/dev/null',
  "awk '$1 > 2' a.txt",
  '[[ 2 > 1 ]]',
  "cat <<'EOF'\na > b; rm x\nEOF",
  "bash -c 'git status'",
  'sort < a.txt',
  'npx prettier --check .',
  'dart format --output=none .',
  'cmd //c "dir kit"',
  'powershell -NoP -NonI -Command Get-ChildItem kit',
  'powershell -i Text Get-ChildItem kit',
  'powershell -Version 5.1 -NoProfile -Command Get-ChildItem kit',
  'cmd /s/c "dir kit"',
  'watch -n 5 git status',
  'flock .scratch/lock git status',
  "trap 'echo done' EXIT",
  'wsl ls kit',
  'git ls-remote origin',
  'command -v cd; echo x > .scratch/a',
  'npm pack --dry-run',
  'terraform plan',
  'flutter analyze',
  'vim --version',
];

const OPEN_WRITES = ['echo x > .scratch/a', 'cp kit/a .scratch/a', 'cd .scratch && echo x > a', 'cd .scratch 2>/dev/null && echo x > a', 'pwsh -wd .scratch -c "Set-Content a x"', 'flock .scratch/lock true', 'terraform -chdir=.scratch plan -out=p'];

test('TC-read-only-guard-03 a Bash command that only reads is allowed', () => {
  for (const command of READS) assert.equal(bash(root, command), '', command);
});

test('TC-read-only-guard-03 a PowerShell command that only reads is allowed', () => {
  for (const command of ['Get-Content a.txt 2>$null | Where-Object { $_ -gt 1 }', 'New-Object System.Text.StringBuilder']) assert.equal(powershell(root, command), '', command);
});

test('TC-read-only-guard-03 a command that writes only under .scratch/ is allowed', () => {
  for (const command of OPEN_WRITES) assert.equal(bash(root, command), '', command);
});

test('TC-read-only-guard-last-limits-02 a dynamic word after a static script name is allowed', () => {
  assert.equal(bash(root, 'pwsh ./s.ps1 $X'), '');
});
