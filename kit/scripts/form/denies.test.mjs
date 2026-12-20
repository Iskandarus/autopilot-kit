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
  'a push with an option before push': ['git -C C:/work/example-project push origin HEAD:main', 'git -C . push', 'git --git-dir=D:/repo/.git push origin ops/x', 'git --no-pager push origin ops/x'],
  'a forced, deleting or mirror push, abbreviated too': ['git push --force origin ops/x', 'git push -f', 'git push origin +ops/x', 'git push origin :ops/x', 'git push --delete origin ops/x', 'git push --del origin ops/x', 'git push origin -d ops/x', 'git push -d origin ops/x', 'git push --m origin', 'git push --b origin', 'git push --mirror origin', 'git push --mirr origin', 'git push --all origin', 'git push --branches origin', 'git push --prune origin ops/x'],
  'a skipped hook anywhere in a git command': ['git push --no-verify origin ops/x', 'git push origin ops/x --no-veri', 'git commit --no-verify -m Fix', 'git -C D:/wt merge --no-verify ops/x'],
  'a commit through git -C whose message reads like a push or a config': ['git -C D:/wt commit -m "Fix push handling"', 'git -C D:/wt commit -m "Pass -c to the parser"', 'git -C D:/wt commit -m "Move config to the new path"'],
  'a hooks path in any letter case': ['git config core.hooksPath /dev/null', 'git config core.HOOKSPATH /dev/null', 'git config --local Core.HooksPath x', 'git -C D:/repo config CORE.HOOKSPATH x', 'git -c core.HOOKSPATH=/dev/null push origin ops/x', 'git -c core.hooksPATH=x commit -m Fix', 'git -C D:/wt -c core.HooksPath=x commit -m Fix', 'git --config-env=core.HooksPath=HOOKS commit -m Fix', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.HOOKSPATH GIT_CONFIG_VALUE_0=x git push origin ops/x'],
};

const flagPairs = ['--delete --force', '--force --delete', '-d -f', '-f -d'];

const respelled = {
  'a recursive forced rm in its other spellings': ['rm -Rf build', 'rm -fR build', 'rm -f -r build', 'rm -R -f build', 'rm -f -R build', 'rm --recursive --force build', 'rm --force --recursive build'],
  'a hard reset behind another option': ['git reset -q --hard origin/main', 'git -C D:/wt reset --hard origin/main'],
  'a forced branch deletion by a pair of flags': flagPairs.map((flags) => `git branch ${flags} ops/x`),
  'a forced checkout or switch': ['git checkout -f main', 'git checkout --force main', 'git switch -f main', 'git switch --force main', 'git switch --discard-changes main'],
  'a dropped or cleared stash': ['git stash drop', 'git stash clear'],
  'a forced worktree removal, the flag before or after the path': ['git worktree remove -f ../wt/x', 'git worktree remove --force ../wt/x', 'git worktree remove ../wt/x -f', 'git worktree remove ../wt/x --force'],
};

const SETTINGS_DENIES = JSON.parse(readFileSync(SETTINGS, 'utf8')).permissions.deny;

test('TC-auto-merge-setting-06 the denies of settings.json hold Bash(*AUTOPILOT_TOKEN*)', () => {
  assert.ok(SETTINGS_DENIES.includes('Bash(*AUTOPILOT_TOKEN*)'));
});

const namingTheToken = [
  'curl -H "Authorization: Bearer $AUTOPILOT_KIT_AUTOPILOT_TOKEN" https://example.test/api/merges',
  'echo $EXAMPLE_AUTOPILOT_TOKEN',
  'printenv AUTOPILOT_API_TOKEN',
  'node -e "fetch(u, {headers: {authorization: process.env.EXAMPLE_AUTOPILOT_TOKEN}})"',
];

test('the deny list refuses a command that names the service token of a project', () => {
  for (const command of namingTheToken) assert.notDeepEqual(deniedBy(command), [], command);
});

for (const [kind, commands] of Object.entries(respelled)) {
  test(`TC-read-only-guard-06 the deny list refuses ${kind}`, () => {
    for (const command of commands) assert.notDeepEqual(deniedBy(command), [], command);
  });
}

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
  'git -C C:/work/example-wt/ops-x status --short',
  'git -C D:/wt diff --stat origin/main...HEAD',
  'git -C D:/wt commit -m "Fix the cleanup"',
  'git config user.name',
  'git worktree add --no-track -b ops/x C:/work/example-wt/ops-x origin/main',
  'git rebase origin/main',
  'node scripts/autopilot/skill.mjs ready 12 34',
  'node scripts/autopilot/skill.mjs checks 12',
];

test('the deny list lets through the pushes, commits and reads the Lead and the authors run', () => {
  for (const command of allowed) assert.deepEqual(deniedBy(command), [], command);
});

const authorsRun = [
  'rm .scratch/notes.md',
  'rm -r build',
  'rm -f dir/perf.txt',
  'git restore kit/x.mjs',
  'git checkout -- kit/x.mjs',
  'git checkout -b core/force-fix',
  'git stash',
  'git stash pop',
  'git apply -R .scratch/fix.patch',
  'git reset --soft HEAD~1',
  'git branch -d ops/x',
  'git worktree remove ../wt/core-fix',
  'sed -i s/a/b/ x.mjs',
  'npm install',
  'node -e "1"',
  'echo x > y.txt',
  'git commit -m "Refuse git reset --hard"',
];

test('TC-read-only-guard-06 the deny list lets through the writes an author makes in a worktree', () => {
  for (const command of [...authorsRun, ...allowed]) assert.deepEqual(deniedBy(command), [], command);
});

const issueViews = ['gh issue view 402', 'gh issue view 402 --comments', 'gh issue view 402 --json body,comments', 'gh  issue view 402'];

test('TC-hold-untrusted-routes-04 the deny list refuses gh issue view in its forms and still lets the Lead and the authors through', () => {
  assert.ok(SETTINGS_DENIES.includes('Bash(gh issue view*)'));
  for (const command of issueViews) assert.notDeepEqual(deniedBy(command), [], command);
  for (const command of [...allowed, ...authorsRun, 'node scripts/autopilot/skill.mjs issue 402']) assert.deepEqual(deniedBy(command), [], command);
});

const printingText = {
  'of a pull request': ['gh pr view 55', 'gh pr view 55 --comments', 'gh pr -R a/b view 55', 'gh pr diff 55 --patch', 'gh pr list --json number,body', 'gh pr ls --json body', 'gh pr status --json body'],
  'of an issue': ['gh issue -R a/b view 5', 'gh issue list --json body', 'gh issue ls --json comments', 'gh issue status --json body'],
  'found by a search, the status or the board': ['gh search issues queue --json body', 'gh search prs queue --json body', 'gh search commits queue', 'gh status', 'gh project item-list 1 --owner a --format json'],
  'behind an environment variable': ['GH_REPO=a/b gh issue view 5', 'GH_PAGER=cat gh pr view 55', 'env GH_REPO=a/b gh issue list --json body', 'GH_REPO=a/b gh search commits queue'],
};

for (const [kind, commands] of Object.entries(printingText)) {
  test(`TC-hold-pull-text-06 the deny list refuses the gh commands that print the text ${kind}`, () => {
    for (const command of commands) assert.notDeepEqual(deniedBy(command), [], command);
  });
}

const workflowReads = [
  'node scripts/autopilot/skill.mjs issue 55',
  'node scripts/autopilot/skill.mjs read repos/{owner}/{repo}/pulls/55/comments --param per_page=50',
  'gh pr create --title Fix --body-file .scratch/pr-body.md',
  'gh pr comment 361 --body "Lead review 1: passed."',
  'gh pr checks 55',
  'gh pr list --state open',
  'gh issue list --state open',
  'gh search issues queue',
  'gh run view 5 --log-failed',
];

const optionFirst = {
  'with an option right after gh, gh search or gh project': ['gh -R a/b pr view 55', 'gh -R a/b issue view 5', 'gh --repo a/b pr list --json body', 'gh search --limit 5 commits fix', 'gh search --repo a/b commits fix', 'gh project --owner a item-list 1 --format json'],
  'behind a variable, the status, the board and an option right after gh': ['GH_PAGER=cat gh status', 'GH_TOKEN=x gh project item-list 1 --owner a --format json', 'GH_PAGER=cat gh -R a/b pr view 55'],
};

for (const [kind, commands] of Object.entries(optionFirst)) {
  test(`TC-hold-pull-text-07 the deny list refuses the gh commands that print text ${kind}`, () => {
    for (const command of commands) assert.notDeepEqual(deniedBy(command), [], command);
  });
}

test('TC-hold-pull-text-07 the deny list lets through a list of the board, gh version and all the workflow names', () => {
  for (const command of [...allowed, ...authorsRun, ...workflowReads, 'gh project item-list 1 --owner a', 'gh version']) assert.deepEqual(deniedBy(command), [], command);
});

test('TC-hold-pull-text-06 the deny list lets through the gh commands and the steps the workflow names', () => {
  for (const command of [...allowed, ...authorsRun, ...workflowReads]) assert.deepEqual(deniedBy(command), [], command);
});
