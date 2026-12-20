// Entries of the kit's deny list, each beside a plain command only it is there for: taking any one of them out turns its test red. A rule that ends in ":*" is read as Claude Code reads it, as a literal prefix.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SETTINGS } from '../../host/settings.mjs';

const deny = () => JSON.parse(readFileSync(SETTINGS, 'utf8')).permissions.deny;

function matches(rule, command) {
  const prefix = /^(.+):\*$/s.exec(rule.trim())?.[1];
  if (prefix !== undefined) return command.replace(/[ \t]+/g, ' ').startsWith(prefix);
  let source = rule.trim().replace(/[.+?^${}()|[\]\\'"]/g, '\\$&').replaceAll('*', '.*');
  if (source.endsWith(' .*') && rule.split('*').length === 2) source = `${source.slice(0, -3)}( .*)?`;
  return new RegExp(`^${source}$`, 's').test(command.replace(/[ \t]+/g, ' '));
}

const refusedBy = (command) => deny().filter((entry) => entry.startsWith('Bash(') && matches(entry.slice(5, -1), command));

const COMMANDS = [
  ['Bash(gh pr merge*)', 'gh pr merge 12 --squash'],
  ['Bash(gh repo *)', 'gh repo delete owner/example'],
  ['Bash(gh api *)', 'gh api repos/owner/example'],
  ['Bash(gh issue view*)', 'gh issue view 12'],
  ['Bash(git push * main)', 'git push origin main'],
  ['Bash(git push * main *)', 'git push origin main --tags'],
  ['Bash(git push *:main)', 'git push origin HEAD:main'],
  ['Bash(git push *:main *)', 'git push origin HEAD:main --tags'],
  ["Bash(git push *main'*)", "git push origin 'main'"],
  ['Bash(git push *main"*)', 'git push origin "main"'],
  ['Bash(git push *refs/heads/main*)', 'git push origin HEAD:refs/heads/main'],
  ['Bash(git push * +*)', 'git push origin +ops/x'],
  ['Bash(git push * :*)', 'git push * ops/x'],
  ['Bash(git push *--force)', 'git push --force'],
  ['Bash(git push *--force *)', 'git push --force origin ops/x'],
  ['Bash(git push -f*)', 'git push -f origin ops/x'],
  ['Bash(git push * -f)', 'git push origin -f'],
  ['Bash(git push * -f *)', 'git push origin -f ops/x'],
  ['Bash(git push *--m*)', 'git push --mirror origin'],
  ['Bash(git push *--al*)', 'git push --all origin'],
  ['Bash(git push *--b*)', 'git push --branches origin'],
  ['Bash(git push *--de*)', 'git push --delete origin ops/x'],
  ['Bash(git push *--pru*)', 'git push --prune origin ops/x'],
  ['Bash(git push -d*)', 'git push -d origin ops/x'],
  ['Bash(git push * -d)', 'git push origin -d'],
  ['Bash(git push * -d *)', 'git push origin -d ops/x'],
  ['Bash(git -* push)', 'git -C . push'],
  ['Bash(git -* push *)', 'git -C . push origin ops/x'],
  ['Bash(git *--no-ver*)', 'git commit --no-verify -m Fix'],
  ['Bash(git *hooksPath*)', 'git status core.hooksPath'],
  ['Bash(git *hookspath*)', 'git status core.hookspath'],
  ['Bash(git -c *)', 'git -c user.name=x commit'],
  ['Bash(git -* -c *)', 'git -C . -c user.name=x commit'],
  ['Bash(git *--config-env*)', 'git status --config-env=a=B'],
  ['Bash(git config * *)', 'git config user.name x'],
  ['Bash(git -* config * *)', 'git -C . config user.name x'],
  ['Bash(*GIT_CONFIG*)', 'GIT_CONFIG_COUNT=1 git status'],
  ['Bash(git update-ref *)', 'git update-ref refs/heads/x HEAD'],
  ['Bash(git reset --hard*)', 'git reset --hard origin/main'],
  ['Bash(git reset * --hard*)', 'git reset -q --hard origin/main'],
  ['Bash(git -* reset --hard*)', 'git -C . reset --hard origin/main'],
  ['Bash(git clean *)', 'git clean -fd'],
  ['Bash(git branch -D *)', 'git branch -D ops/x'],
  ['Bash(git branch * -D *)', 'git branch ops/x -D other'],
  ['Bash(git branch *--delete *--force*)', 'git branch --delete --force ops/x'],
  ['Bash(git branch *--force *--delete*)', 'git branch --force --delete ops/x'],
  ['Bash(git branch -d -f *)', 'git branch -d -f ops/x'],
  ['Bash(git branch -f -d *)', 'git branch -f -d ops/x'],
  ['Bash(git checkout -f*)', 'git checkout -f main'],
  ['Bash(git checkout --force*)', 'git checkout --force main'],
  ['Bash(git switch -f*)', 'git switch -f main'],
  ['Bash(git switch --force*)', 'git switch --force main'],
  ['Bash(git switch --discard-changes*)', 'git switch --discard-changes main'],
  ['Bash(git stash drop*)', 'git stash drop'],
  ['Bash(git stash clear*)', 'git stash clear'],
  ['Bash(git worktree remove -f*)', 'git worktree remove -f ../wt/x'],
  ['Bash(git worktree remove --force*)', 'git worktree remove --force ../wt/x'],
  ['Bash(git worktree remove * -f)', 'git worktree remove ../wt/x -f'],
  ['Bash(git worktree remove * --force)', 'git worktree remove ../wt/x --force'],
  ['Bash(rm -rf *)', 'rm -rf build'],
  ['Bash(rm -fr *)', 'rm -fr build'],
  ['Bash(rm -r -f *)', 'rm -r -f build'],
  ['Bash(rm -Rf *)', 'rm -Rf build'],
  ['Bash(rm -fR *)', 'rm -fR build'],
  ['Bash(rm -f -r *)', 'rm -f -r build'],
  ['Bash(rm -R -f *)', 'rm -R -f build'],
  ['Bash(rm -f -R *)', 'rm -f -R build'],
  ['Bash(rm --recursive --force *)', 'rm --recursive --force build'],
  ['Bash(rm --force --recursive *)', 'rm --force --recursive build'],
  ['Bash(*AUTOPILOT_TOKEN*)', 'echo $EXAMPLE_AUTOPILOT_TOKEN'],
  ['Bash(*AUTOPILOT_API_TOKEN*)', 'printenv AUTOPILOT_API_TOKEN'],
];

for (const [entry, command] of COMMANDS) {
  test(`the deny list holds ${entry} and it refuses ${command}`, () => {
    assert.ok(deny().includes(entry));
    assert.ok(refusedBy(command).includes(entry), `${command} is refused by ${refusedBy(command).join(' ')}`);
  });
}

for (const tool of ['mcp__github__merge_pull_request', 'mcp__github__push_files', 'mcp__github__create_or_update_file', 'mcp__github__delete_file', 'mcp__github__update_pull_request_branch']) {
  test(`the deny list holds the GitHub tool ${tool}`, () => {
    assert.ok(deny().includes(tool));
  });
}
