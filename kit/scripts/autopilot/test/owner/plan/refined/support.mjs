// The agreed plan of 500 whose task 501 is reworded from D1 to D1R before its work: the judgement of the reviewer and the Russian text as files, the step called with both, what the bot and the parent got, and the exact record of the first change.

import { fileOf, LINK, T, T1, T2, W1, W2 } from '../card/support.mjs';
import { agreeInChat } from '../chat/support.mjs';
import { D1, PARENT, planText, planWorld, sha256, taskBody } from '../support.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from '../../../../service/texts.mjs';

export const D1R = '- [ ] AC1: the first part answers ok with exit code 0.\n- [ ] AC2: the first part refuses an empty input with the code badInput.';
export const WHY = 'Both criteria name the same behaviour, now with its code.';
export const NOW = W1.replace(/\.$/, ' badInput.');
export const WHY_RU = '\u0421\u043c\u044b\u0441\u043b \u0442\u043e\u0442 \u0436\u0435.';
export const HEAD_OF_501 = `#${501} core/x-one: ${T1}`;

export const [S1, S3] = D1.split('\n');
export const HEAD_OF_503 = `#${503} core/x-three: ${T2}`;
export const SPLIT_LINE = `Split: 503 core/x-three ${sha256(S3)} from 501`;

export const SOURCE = { version: 1, tasks: { 501: { agreed: sha256(D1), to: sha256(D1R) } } };

export const RECORD = ['Plan refined: version 1, change 1', 'By: the reviewer', 'At: 2026-12-21 14:30 (09:30 UTC)', `Plan: ${sha256(planText())}`, `Reworded: 501 ${sha256(D1)} ${sha256(D1R)}`].join('\n');

export const body501 = (doneWhen, more = {}) => taskBody({ role: 'core', slug: 'x-one', doneWhen, ...more });

export const JUDGED = { was: D1, to: sha256(D1R), same: true, why: WHY };
export const RUSSIAN = { ...SOURCE.tasks[501], title: T1, was: W1, doneWhen: NOW, why: WHY_RU };

export const judgedFile = (more = {}) => fileOf({ tasks: { 501: { ...JUDGED, ...more } } });
export const russianFile = (more = {}) => fileOf({ title: T, tasks: { 501: { ...RUSSIAN, ...more } } });

export const refineWith = (plan, { judged = judgedFile(), russian = russianFile() } = {}) => plan(String(PARENT), '--refined', ...(judged === null ? [] : ['--judged', judged]), ...(russian === null ? [] : ['--ru-file', russian]));

export const body503 = (doneWhen = S3, more = {}) => taskBody({ role: 'core', slug: 'x-three', doneWhen, ...more });

/** The two files of a split: 501 keeps `first`, and `others`, 503 with S3 unless told otherwise, hold the rest; `entry` changes the judgement of 501 and `part` that of every other. */
export const splitFiles = ({ first = S1, others = { 503: S3 }, entry = {}, part = {} } = {}) => {
  const numbers = Object.keys(others);
  const hashes = numbers.map((number) => [number, { to: sha256(others[number]) }]);
  return {
    judged: fileOf({ tasks: { 501: { ...JUDGED, to: sha256(first), with: numbers.map(Number), ...entry }, ...Object.fromEntries(hashes.map(([number, hash]) => [number, { ...hash, ...part }])) } }),
    russian: fileOf({ title: T, tasks: { 501: { ...RUSSIAN, to: sha256(first) }, ...Object.fromEntries(hashes.map(([number, hash]) => [number, { ...hash, title: T2, doneWhen: W2 }])) } }),
  };
};

/** The text one notice of `change` carries for 501. */
export const noticeOf = (change = 1, { was = W1, doneWhen = NOW, split = [], why = WHY_RU } = {}) => text('planRefined', {
  link: LINK,
  title: T,
  version: 1,
  change,
  plan: [HEAD_OF_501, `${text('planRefinedWas')}\n${was}`, `${text('planRefinedNow')}\n${doneWhen}`, ...split, `${text('planRefinedWhy')}\n${why}`].join('\n\n'),
});

export const inPlan = (more = {}) => ({ ok: true, inPlan: true, plan: PARENT, version: 1, by: 'chat', ...more });
export const outside = (reason, version = 1) => ({ ok: true, inPlan: false, reason, plan: PARENT, version });

/** The main folder of `world` made a repository with one commit no ref names, which git answers for from then on. */
function startedRepository(world) {
  const git = (...args) => execFileSync('git', args, { cwd: world.context.root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim();
  git('init', '-q');
  const tree = git('hash-object', '-t', 'tree', '-w', '--stdin');
  world.github.realGit = true;
  return { git, commit: git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit-tree', tree, '-m', 'Start') };
}

/** The plan world agreed in the chat as version 1, then 501 set to `doneWhen`; `sent` holds the notices and `recorded` the comments since. */
export async function refinedWorld({ doneWhen = D1R, ...options } = {}) {
  const world = await planWorld(options);
  assert.equal((await agreeInChat(world.plan)).version, 1);
  const [notices, comments] = [world.notices().length, world.posted().length];
  const setBody = (number, body) => { world.github.issues[number].body = body; };
  setBody(501, body501(doneWhen));
  return {
    ...world,
    setBody,
    refine: (files) => refineWith(world.plan, files),
    task: (number = 501) => world.plan('--task', String(number)),
    sent: () => world.notices().slice(notices),
    recorded: () => world.posted().slice(comments),
    realBranch: (ref) => {
      const { git, commit } = startedRepository(world);
      git('update-ref', ref, commit);
    },
    pushedElsewhere: (branch) => {
      const { git, commit } = startedRepository(world);
      const origin = join(mkdtempSync(join(tmpdir(), 'refined-')), 'origin.git');
      git('init', '-q', '--bare', origin);
      git('remote', 'add', 'origin', origin);
      git('push', '-q', origin, `${commit}:refs/heads/${branch}`);
    },
  };
}

/** The refined world where 501 keeps S1 and the sub-issue 503 of 500 reads as `body`; `options` are those of the plan world. */
export async function splitWorld(body = body503(), options = {}) {
  const world = await refinedWorld({ doneWhen: S1, ...options });
  const add = (number, text) => {
    world.github.issues[number] = { state: 'OPEN', labels: [], title: `Issue ${number}`, body: text };
    world.github.parents[number] = PARENT;
  };
  add(503, body);
  return { ...world, add };
}

/** Asserts that the step refused with `reason`, sent and recorded nothing, and left 501 answering `standing`. */
export async function assertNothingRecorded(world, answer, reason, standing = outside('criteriaChanged')) {
  assert.equal(answer.ok, false);
  assert.match(answer.reason, reason);
  assert.deepEqual(world.sent(), []);
  assert.deepEqual(world.recorded(), []);
  assert.deepEqual(await world.task(), standing);
}
