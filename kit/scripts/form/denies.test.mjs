// The relay's deny list against the commands it must refuse and the ones the Lead runs, under Claude Code's matching of a Bash rule: a `*` is any text, letter case counts, runs of spaces are one.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const SETTINGS = join(dirname(fileURLToPath(import.meta.url)), '..', 'autopilot', 'settings.json');
const rules = JSON.parse(readFileSync(SETTINGS, 'utf8')).permissions.deny.map((rule) => /^Bash\((.*)\)$/.exec(rule)?.[1]).filter(Boolean);

function matches(rule, command) {
  let source = rule.trim().replace(/[.+?^${}()|[\]\\'"]/g, '\\$&').replaceAll('*', '.*');
  if (source.endsWith(' .*') && rule.split('*').length === 2) source = `${source.slice(0, -3)}( .*)?`;
  return new RegExp(`^${source}$`, 's').test(command.replace(/[ \t]+/g, ' '));
}

const deniedBy = (command) => rules.filter((rule) => matches(rule, command));

const refused = {
  'a push naming main': ['git push origin main', 'git push -u origin main', 'git push origin HEAD:main', 'git push origin HEAD:refs/heads/main', "git push origin 'main'", 'git push origin "HEAD:main"'],
  'a push with an option before push': ['git -C D:/Programming/tg-resource-manager push origin HEAD:main', 'git -C . push', 'git --git-dir=D:/repo/.git push origin ops/x', 'git --no-pager push origin ops/x'],
  'a forced, deleting or mirror push, abbreviated too': ['git push --force origin ops/x', 'git push -f', 'git push origin +ops/x', 'git push origin :ops/x', 'git push --delete origin ops/x', 'git push --del origin ops/x', 'git push origin -d ops/x', 'git push -d origin ops/x', 'git push --m origin', 'git push --b origin', 'git push --mirror origin', 'git push --mirr origin', 'git push --all origin', 'git push --branches origin', 'git push --prune origin ops/x'],
  'a skipped hook anywhere in a git command': ['git push --no-verify origin ops/x', 'git push origin ops/x --no-veri', 'git commit --no-verify -m Fix', 'git -C D:/wt merge --no-verify ops/x'],
  'a commit through git -C whose message reads like a push or a config': ['git -C D:/wt commit -m "Fix push handling"', 'git -C D:/wt commit -m "Pass -c to the parser"', 'git -C D:/wt commit -m "Move config to the new path"'],
  'a hooks path in any letter case': ['git config core.hooksPath /dev/null', 'git config core.HOOKSPATH /dev/null', 'git config --local Core.HooksPath x', 'git -C D:/repo config CORE.HOOKSPATH x', 'git -c core.HOOKSPATH=/dev/null push origin ops/x', 'git -c core.hooksPATH=x commit -m Fix', 'git -C D:/wt -c core.HooksPath=x commit -m Fix', 'git --config-env=core.HooksPath=HOOKS commit -m Fix', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.HOOKSPATH GIT_CONFIG_VALUE_0=x git push origin ops/x'],
};

for (const [kind, commands] of Object.entries(refused)) {
  test(`the deny list refuses ${kind}`, () => {
    for (const command of commands) assert.notDeepEqual(deniedBy(command), [], command);
  });
}

const allowed = [
  'git push -u origin ops/batch-sessions',
  'git push --force-with-lease',
  'git push --force-with-lease origin ops/batch-sessions',
  'git push origin ops/domain-main-fix',
  'git commit -m "Refuse a push to main, a branch deletion and a mirror push"',
  'git -C D:/Programming/tgrm-wt/ops-x status --short',
  'git -C D:/wt diff --stat origin/main...HEAD',
  'git -C D:/wt commit -m "Fix the cleanup"',
  'git config user.name',
  'git worktree add --no-track -b ops/x D:/Programming/tgrm-wt/ops-x origin/main',
  'git rebase origin/main',
];

test('the deny list lets through the pushes, commits and reads the Lead and the authors run', () => {
  for (const command of allowed) assert.deepEqual(deniedBy(command), [], command);
});
