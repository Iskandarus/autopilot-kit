// Entries of the kit's deny list, each beside a plain command only it is there for: taking any one of them out turns its test red. An entry with no such command is named.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SETTINGS } from '../../host/settings.mjs';
import { refusedBy, starredPrefixes, unnamedEntries } from '../support/deny/rules.mjs';

const deny = () => JSON.parse(readFileSync(SETTINGS, 'utf8')).permissions.deny;

const COMMANDS = [
  ['Bash(gh pr merge*)', 'gh pr merge 12 --squash'],
  ['Bash(gh repo *)', 'gh repo delete owner/example'],
  ['Bash(gh api *)', 'gh api repos/owner/example'],
  ['Bash(gh issue view*)', 'gh issue view 12'],
  ['Bash(gh -*)', 'gh -R a/b pr view 55'],
  ['Bash(gh issue -*)', 'gh issue -R a/b view 5'],
  ['Bash(gh issue l*--json*)', 'gh issue list --json body'],
  ['Bash(gh issue status*--json*)', 'gh issue status --json body'],
  ['Bash(gh pr -*)', 'gh pr -R a/b view 55'],
  ['Bash(gh pr view*)', 'gh pr view 55'],
  ['Bash(gh pr diff*)', 'gh pr diff 55'],
  ['Bash(gh pr l*--json*)', 'gh pr list --json body'],
  ['Bash(gh pr status*--json*)', 'gh pr status --json body'],
  ['Bash(gh search -*)', 'gh search --limit 5 commits fix'],
  ['Bash(gh search *--json*)', 'gh search issues queue --json body'],
  ['Bash(gh search commits*)', 'gh search commits queue'],
  ['Bash(gh status*)', 'gh status'],
  ['Bash(gh project -*)', 'gh project --owner a item-list 1'],
  ['Bash(gh project item-*--format*)', 'gh project item-list 1 --owner a --format json'],
  ['Bash(*=* gh -*)', 'env GH_PAGER=cat gh -R a/b pr view 55'],
  ['Bash(*=* gh issue *)', 'GH_REPO=a/b gh issue list'],
  ['Bash(*=* gh pr *)', 'GH_PAGER=cat gh pr checks 55'],
  ['Bash(*=* gh search *)', 'GH_REPO=a/b gh search issues queue'],
  ['Bash(*=* gh status*)', 'env GH_PAGER=cat gh status'],
  ['Bash(*=* gh project *)', 'GH_PAGER=cat gh project item-list 1 --owner a'],
  ['Bash(git push * main)', 'git push origin main'],
  ['Bash(git push * main *)', 'git push origin main --tags'],
  ['Bash(git push *:main)', 'git push origin HEAD:main'],
  ['Bash(git push *:main *)', 'git push origin HEAD:main --tags'],
  ["Bash(git push *main'*)", "git push origin 'main'"],
  ['Bash(git push *main"*)', 'git push origin "main"'],
  ['Bash(git push *refs/heads/main*)', 'git push origin HEAD:refs/heads/main'],
  ['Bash(git push * +*)', 'git push origin +ops/x'],
  ['Bash(git push * :**)', 'git push origin :ops/x'],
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
    assert.deepEqual(refusedBy(deny(), command), [entry]);
  });
}

test('TC-deny-colon-push-01 one entry refuses a push that deletes a branch by the colon form', () => {
  const deletions = ['git push origin :ops/x', 'git push origin :refs/heads/ops/x', 'git push -u origin :ops/x', 'git push origin ops/y :ops/x', 'git push  origin  :ops/x', 'git push origin :'];
  for (const command of deletions) assert.deepEqual(refusedBy(deny(), command), ['Bash(git push * :**)'], command);
  assert.equal(deny().includes('Bash(git push * :*)'), false);
});

test('TC-deny-colon-push-02 no entry refuses a push that names both sides of the colon', () => {
  const pushes = ['git push origin ops/x:ops/x', 'git push -u origin HEAD:ops/x', 'git push origin HEAD:refs/heads/ops/x', 'git push --force-with-lease origin ops/x:ops/x'];
  for (const command of pushes) assert.deepEqual(refusedBy(deny(), command), [], command);
});

test('TC-deny-colon-push-03 an entry with a * before a trailing :* is named, and the deny list holds none', () => {
  const mixed = ['Bash(git push * :*)', 'Bash(*foo:*)'];
  const plain = ['Bash(npm run test:*)', 'Bash(git push *:main)', 'Bash(git push *:main *)', 'Bash(git push * :**)'];
  assert.deepEqual(starredPrefixes([...plain, ...mixed]), mixed);
  assert.deepEqual(starredPrefixes(deny()), []);
});

test('TC-deny-colon-push-05 an entry with no row in the table is named, and the deny list holds none', () => {
  const withoutStatus = COMMANDS.filter(([entry]) => entry !== 'Bash(gh status*)');
  assert.deepEqual(unnamedEntries([...deny(), 'Bash(git gc*)'], COMMANDS), ['Bash(git gc*)']);
  assert.deepEqual(unnamedEntries(deny(), withoutStatus), ['Bash(gh status*)']);
  assert.ok(deny().includes('mcp__github__merge_pull_request'));
  assert.deepEqual(unnamedEntries(deny(), COMMANDS), []);
});

for (const tool of ['mcp__github__merge_pull_request', 'mcp__github__push_files', 'mcp__github__create_or_update_file', 'mcp__github__delete_file', 'mcp__github__update_pull_request_branch']) {
  test(`the deny list holds the GitHub tool ${tool}`, () => {
    assert.ok(deny().includes(tool));
  });
}
