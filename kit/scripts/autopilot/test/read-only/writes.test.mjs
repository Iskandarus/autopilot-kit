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
  launchers: [
    ['cmd //c "del kit\\a"', 'del'],
    ['cmd //k "del kit\\a"', 'del'],
    ['cmd /r del kit\\a', 'del'],
    ['powershell -NoP -NonI -W Hidden -Exec Bypass -Command Remove-Item kit/a', 'Remove-Item'],
    ['powershell -ex Bypass Remove-Item kit/a', 'Remove-Item'],
    ['pwsh -CustomPipeName x -c Remove-Item kit/a', 'Remove-Item'],
    ['pwsh -wd kit -c "Set-Content .scratch/a x"', 'Set-Content'],
    ['powershell -NoProfile -WorkingDirectory kit -Command "Set-Content .scratch/a x"', 'Set-Content'],
    ['powershell -v "x; Remove-Item kit/a"', 'Remove-Item'],
    ['powershell -NoProfile -v "x; Remove-Item kit/a"', 'Remove-Item'],
    ['powershell -psc "x; Remove-Item kit/a"', 'Remove-Item'],
    ['powershell -cus "x; Remove-Item kit/a"', 'Remove-Item'],
    ['powershell -settings "x; Remove-Item kit/a"', 'Remove-Item'],
    ['powershell -i Text Remove-Item kit/a', 'Remove-Item'],
    ['powershell -in Text Remove-Item kit/a', 'Remove-Item'],
    ['powershell -Version 5.1 -c Remove-Item kit/a', 'Remove-Item'],
    ['powershell -wd .scratch -c "Remove-Item a"', 'Remove-Item'],
    ['cmd /s/c del kit\\a', 'del'],
    ['cmd /q/k del kit\\a', 'del'],
    ['cmd /e:on/c del kit\\a', 'del'],
    ['cmd /D/S/C "del kit\\a"', 'del'],
    ['cmd /s/cdel kit\\a', 'del'],
    ['cmd S:/c del kit\\a', 'del'],
  ],
  wrappers: [
    ['watch rm kit/a', 'rm'],
    ['watch -n 5 -x rm kit/a', 'rm'],
    ['setsid rm kit/a', 'rm'],
    ['flock .scratch/lock rm kit/a', 'rm'],
    ['flock .scratch/lock -c "rm kit/a"', 'rm'],
    ['flock kit/lock true', 'flock'],
    ['wsl rm kit/a', 'rm'],
    ['wsl -e rm kit/a', 'rm'],
    ['wsl --cd kit -- touch .scratch/a', 'touch'],
    ['coproc rm kit/a', 'rm'],
    ['coproc NAME { rm kit/a; }', 'rm'],
    ["trap 'rm kit/a' EXIT", 'rm'],
    ["git fetch --upload-pack 'touch kit/a' origin", 'upload-pack'],
    ["git ls-remote -u 'touch kit/a' origin", 'git ls-remote -u'],
    ['git -c protocol.ext.allow=always fetch origin', 'protocol.ext.allow'],
  ],
  folders: [
    ['builtin cd kit; echo x > .scratch/a', '.scratch/a'],
    ['command cd kit; echo x > .scratch/a', '.scratch/a'],
    ['\\cd kit; echo x > .scratch/a', '.scratch/a'],
    ['"cd" kit; echo x > .scratch/a', '.scratch/a'],
    ['time cd kit; echo x > .scratch/a', '.scratch/a'],
    ['eval cd kit; echo x > .scratch/a', '.scratch/a'],
    ['eval "cd kit"; echo x > .scratch/a', '.scratch/a'],
    ['source kit/x.sh; echo x > .scratch/a', '.scratch/a'],
    ['cd kit 2>/dev/null; echo x > .scratch/a', '.scratch/a'],
    ['sudo -D kit touch .scratch/a', 'touch'],
    ['CDPATH=kit; cd .scratch && echo x > a.md', 'a.md'],
    ['export CDPATH=kit && cd .scratch && echo x > a.md', 'a.md'],
    ['cd .scratch && true & rm a.md', 'rm'],
    ['{ cd .scratch; } & rm a.md', 'rm'],
  ],
  fed: [
    ['cat x | bash -c python', 'python'],
    ['cat x | { python; }', 'python'],
    ['cat x | (cd kit; python)', 'python'],
    ['echo x | pwsh -NoLogo -File -', 'pwsh'],
  ],
  writers: [
    ["gawk -i inplace '{print}' kit/a", 'gawk'],
    ['awk -i inplace 1 kit/a', 'awk'],
    ["ex -sc 'wq' kit/a", 'ex'],
    ['vim -c wq kit/a', 'vim'],
    ["printf 'w\\n' | ed kit/a", 'ed'],
    ['rsync --remove-source-files kit/a .scratch/', 'rsync'],
    ['npm pack', 'npm pack'],
    ['flutter clean', 'flutter clean'],
    ['flutter build apk', 'flutter build'],
    ['terraform apply', 'terraform apply'],
    ['terraform plan -out=kit/p', 'terraform'],
    ['terraform -chdir=kit plan -out=.scratch/p', 'terraform'],
    ['csplit kit/a 5', 'csplit'],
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
  ["& 'cd' kit; Set-Content .scratch/a x", 'Set-Content'],
  ["New-Object IO.StreamWriter('kit/a')", 'New-Object'],
  ['New-Object -TypeName System.IO.StreamWriter -ArgumentList kit/a', 'New-Object'],
  ['Install-Module Foo', 'Install-Module'],
];

test('TC-read-only-guard-02 a PowerShell call that writes outside the open folders is denied naming the command', () => {
  for (const [command, named] of POWERSHELL) {
    const reason = denialReason(powershell(root, command));
    assert.notEqual(reason, COMMAND_UNREADABLE, command);
    assert.ok(reason.includes(named), `${command}: ${reason}`);
  }
});

test('TC-read-only-guard-02 with CDPATH in the environment a cd it may move is not followed', () => {
  const reason = denialReason(bash(root, 'cd .scratch && echo x > a.md', { env: { CDPATH: 'kit' } }));
  assert.ok(reason.includes('a.md'), reason);
});
