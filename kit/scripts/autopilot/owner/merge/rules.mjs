// The rules a merge by the session holds to, in order, each refusal named by a code with its reason and the line the owner reads on the card, and the shorter ones of the revert of its own merge.

import { readEvents } from '../../analyze/read/journal.mjs';
import { matchesPattern, patternRoot } from '../../config/patterns.mjs';
import { issueBody } from '../../parallel/issues.mjs';
import { pauseOf } from '../../red-main/pause.mjs';
import { notARevert } from '../../red-main/reverted/inverse.mjs';
import { currentJournal, eventsPathOf } from '../../run/journal.mjs';
import { openQuestion } from '../../service/state/questions.mjs';
import { text } from '../../service/texts.mjs';
import { ROUND_CAP, roundsOf } from '../../shift/rounds.mjs';
import { run } from '../../shell.mjs';
import { changedLinesArgs, diffEnvironment } from '../../task-diff/args.mjs';
import { namesOf } from '../plan/sections.mjs';
import { taskInPlan } from '../plan/task.mjs';
import { ownerPathsChanged } from './paths.mjs';
import { reviewOf } from './review.mjs';
import { MERGED_REF, localMain, mergedAutoMerge, mergedOwnerPaths, mergedRoles, mergedTestFolders } from './setting.mjs';

const REMOTE_DIFFERS = 'the local origin/main differs from the remote: fetch and call ready again';

const CASE_ID = 'TC-[A-Za-z0-9-]+';

const refusal = (code, reason, key, values = {}) => ({ code, reason, line: text(key, values) });

function offRule({ root }, remote) {
  if (!mergedAutoMerge(root).enabled) return refusal('off', "merges without the owner's press are off in the configuration on origin/main", 'sessionMergeOff');
  return remote !== null && remote === localMain(root) ? null : refusal('off', REMOTE_DIFFERS, 'sessionMergeRemoteDiffers');
}

function pausedRule(context) {
  const pause = pauseOf(context);
  return pause ? refusal('paused', `merges by the session are paused: ${pause.reason}; only the owner's answer in the bot resumes them`, 'sessionMergePaused') : null;
}

function branchRule(context, { number, names, pull }) {
  if (pull.base !== 'main') return refusal('notOwnBranch', `pull request #${pull.number} targets ${pull.base}, not main of this repository`, 'sessionMergeNotMain');
  const own = names.reason ? null : `${names.role}/${names.slug}`;
  if (!pull.fork && pull.branch === own) return null;
  const wanted = own ? `${own} of this repository` : `a branch of this repository named by the Role and Slug lines of issue ${number}`;
  return refusal('notOwnBranch', `pull request #${pull.number} comes from ${pull.fork ? 'a fork' : pull.branch}, not from ${wanted}`, 'sessionMergeNotOwnBranch');
}

const PLAN_REASONS = {
  notInPlan: ({ number }) => `issue ${number} is in no agreed plan`,
  planChanged: ({ plan, version }) => `the Plan of issue ${plan} changed after version ${version} was agreed`,
  criteriaChanged: ({ number, version }) => `the Done when of issue ${number} changed after version ${version} of its plan was agreed`,
  taskChanged: ({ number, version }) => `the Role or Slug line of issue ${number} changed after version ${version} of its plan was agreed`,
};

const PLAN_KEYS = { notInPlan: 'sessionMergeNotInPlan', planChanged: 'sessionMergePlanChanged', criteriaChanged: 'sessionMergeCriteriaChanged', taskChanged: 'sessionMergeTaskChanged' };

function planRule({ root }, { number }) {
  const answer = taskInPlan(root, number);
  if (answer.inPlan) return null;
  const code = Object.hasOwn(PLAN_REASONS, answer.reason) ? answer.reason : 'notInPlan';
  return refusal(code, PLAN_REASONS[code]({ number, ...answer }), PLAN_KEYS[code]);
}

function ownerPathRule({ root }, { change }) {
  const [found] = ownerPathsChanged(mergedOwnerPaths(root), change.map(({ path }) => path));
  return found ? refusal('ownerPath', `${found.path} is a path only the owner merges (${found.group}: ${found.entry})`, 'sessionMergeOwnerPath', { path: found.path }) : null;
}

const inFolder = (folder, path) => path === folder.replace(/\/$/, '') || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);

function roleRule({ root }, { names, change }) {
  const folders = mergedRoles(root)?.[names.role]?.folders ?? [];
  const outside = change.find(({ path }) => !folders.some((folder) => inFolder(folder, path)));
  return outside ? refusal('outsideRole', `${outside.path} is outside the folders of the role ${names.role}`, 'sessionMergeOutsideRole', { path: outside.path, role: names.role }) : null;
}

function sizeRule({ root }, { change }) {
  const limit = mergedAutoMerge(root).maxChangedLines;
  const binary = change.find(({ lines }) => lines === null);
  const total = change.reduce((sum, { lines }) => sum + (lines ?? 0), 0);
  if (!binary && total <= limit) return null;
  return refusal('tooLarge', binary ? `${binary.path} is a binary file, which the limit of ${limit} changed lines cannot count` : `the change has ${total} changed lines, over the limit of ${limit}`, 'sessionMergeTooLarge', { limit });
}

function questionRule({ stateDir, stateLock }, { number }) {
  const question = openQuestion(stateDir, number, stateLock);
  return question && question.answeredBy === undefined ? refusal('openQuestion', `a question of issue ${number} is open`, 'sessionMergeOpenQuestion') : null;
}

function roundsRule({ root }, { number }) {
  const journal = currentJournal(root);
  const rounds = journal ? roundsOf(readEvents(eventsPathOf(journal)).events, number).length : 0;
  return rounds < ROUND_CAP ? null : refusal('rounds', `task ${number} has had ${rounds} rounds`, 'sessionMergeRounds', { rounds });
}

function reviewRule({ root }, { pull }) {
  const review = reviewOf(root, pull.number);
  return review.reviewed ? null : refusal('notReviewed', review.reason, 'sessionMergeNotReviewed');
}

/** The case IDs the test files of `commit` in `folders` name. */
function caseIds(root, commit, folders) {
  const found = run('git', ['grep', '-I', '-o', '-E', '-e', CASE_ID, commit, '--', ...folders.map(patternRoot)], { cwd: root });
  if (!found.ok && found.status !== 1) throw new Error(`The case IDs of the tests at ${commit} cannot be read: ${found.stderr.trim()}`);
  return new Set(found.stdout.split('\n').filter(Boolean).flatMap((line) => {
    const rest = line.slice(commit.length + 1);
    const path = rest.slice(0, rest.lastIndexOf(':'));
    return folders.some((pattern) => matchesPattern(pattern, path)) ? [rest.slice(path.length + 1)] : [];
  }));
}

function casesRule({ root }, { pull }) {
  const folders = mergedTestFolders(root);
  const atHead = caseIds(root, pull.head, folders);
  const removed = [...caseIds(root, MERGED_REF, folders)].filter((id) => !atHead.has(id)).sort();
  return removed.length === 0 ? null : refusal('caseRemoved', `the cases ${removed.join(', ')} are in the tests of origin/main but not at the head`, 'sessionMergeCaseRemoved', { ids: removed.join(', ') });
}

/** Each path the change of `head` touches with its added and deleted lines, null for a binary file; throws when git cannot read it. */
function changeOf(root, head) {
  const listed = run('git', changedLinesArgs(`${MERGED_REF}...${head}`), { cwd: root, env: diffEnvironment() });
  if (!listed.ok) throw new Error(`The change of ${head} cannot be read here: ${listed.stderr.trim()}. Fetch it and call again.`);
  return listed.stdout.split('\0').filter(Boolean).map((record) => {
    const [added, deleted, ...path] = record.split('\t');
    return { path: path.join('\t'), lines: added === '-' ? null : Number(added) + Number(deleted) };
  });
}

const RULES = [branchRule, planRule, ownerPathRule, roleRule, sizeRule, questionRule, roundsRule, reviewRule, casesRule];

/** The first rule the merge of `pull` for issue `number` breaks as `{code, reason, line}`, or null when every rule holds; `remote` is the commit `git ls-remote` names for main. */
export function ruleRefusal(context, number, pull, remote) {
  const off = offRule(context, remote) ?? pausedRule(context);
  if (off) return off;
  const task = { number, pull, names: namesOf(number, issueBody(context.root, number)), change: changeOf(context.root, pull.head) };
  for (const rule of RULES) {
    const broken = rule(context, task);
    if (broken) return broken;
  }
  return null;
}

/** The first rule the merge of the revert `pull` for issue `number` breaks, as `ruleRefusal` answers: on, not paused, and the exact inverse of a merge the session made of that issue. */
export function revertRefusal(context, number, pull, remote) {
  const off = offRule(context, remote) ?? pausedRule(context);
  if (off) return off;
  const reason = notARevert(context.root, number, pull);
  return reason ? refusal('notARevert', reason, 'sessionMergeNotARevert') : null;
}
