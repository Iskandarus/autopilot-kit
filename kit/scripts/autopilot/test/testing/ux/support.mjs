// The merge world with the section ux: a change of kit/ui/home.txt, eight UX rules on main (the kit's own seven and one the project learned), and the ways a report is given.

import '../../support/sandbox.mjs';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, useConfig } from '../../../config/active.mjs';
import { uxSection } from '../../../config/rules.mjs';
import { text } from '../../../service/texts.mjs';
import { logEvent } from '../../../run/events.mjs';
import { ISSUE, PR, mergeWorld } from '../../owner/merge/step/support.mjs';
import { readSkill } from '../../release/skill/ux-rules/support.mjs';

export { ISSUE, PR };

export const UX = { paths: ['kit/ui/'] };
export const UI_FILE = 'kit/ui/home.txt';
export const SKILL_FILE = '.claude/skills/ux-rules/SKILL.md';
export const RULES_FILE = 'docs/ux/rules.md';
export const LEARNED = '# Learned rules\n\n## UX-P01: Keep the filter';
export const SKILL_TEXT = readSkill('SKILL.md').trimEnd();
export const REASONS = { 'UX-06': 'nothing here is removed', 'UX-P01': 'needs a running app' };

const COMPLETE = {
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((number) => [`UX-0${number}`, 'pass'])),
  'UX-P01': `not checked: ${REASONS['UX-P01']}`,
  'UX-06': `not checked: ${REASONS['UX-06']}`,
};

/** The text of the complete report with the lines of `changes` instead; a null leaves the line out. */
export const report = (changes = {}) => Object.entries({ ...COMPLETE, ...changes }).filter(([, state]) => state !== null).map(([id, state]) => `${id}: ${state}\n`).join('');

export const notCheckedBy = (source) => Object.entries(REASONS).map(([id, reason]) => ({ id, reasons: { [source]: reason } }));

export const uxLine = (count, total) => text('uxNotChecked', { count, total });

const AGENT = (groups) => (groups.length > 1 ? 'qa-both' : `qa-${groups[0]}`);
const TEST_ON = { desktop: 'Desktop', mobile: 'Mobile' };

/** The merge world with the section ux; a null in `mainFiles` leaves that file out of main. */
export async function uxWorld({ mainFiles = {}, ...options } = {}) {
  const onMain = Object.entries({ [SKILL_FILE]: SKILL_TEXT, [RULES_FILE]: LEARNED, ...mainFiles }).filter(([, content]) => content !== null);
  const world = await mergeWorld({ autoMerge: null, ux: UX, files: { [UI_FILE]: 'home' }, mainFiles: Object.fromEntries(onMain), ...options });
  const { github, base, root } = world;
  const folder = join(root, '.git', 'autopilot', 'ux');
  const head = () => github.pulls[PR].head;
  const withReport = (content) => (content === undefined ? [] : ['--ux-report', world.reportFile(content)]);
  let files = 0;
  return Object.assign(world, {
    reportFile(content) {
      files += 1;
      const path = join(base, `report-${files}.txt`);
      writeFileSync(path, content);
      return path;
    },
    /** Puts the card in In test with the testers of `groups` on it. */
    inTest(...groups) {
      github.board.set(ISSUE, 'In test');
      github.agents.set(ISSUE, AGENT(groups));
      github.testOn.set(ISSUE, groups.length > 1 ? 'Both' : TEST_ON[groups[0]]);
    },
    /** Logs the test-take of the tester of `group`. */
    take: (group, taken = head()) => logEvent(root, 'test_take', { issue: ISSUE, group, head: taken }),
    done: (group, result, content) => world.call('test-done', group, ISSUE, result, ...withReport(content)),
    verdict: (result, content) => world.call('verdict', PR, result, head(), ...withReport(content)),
    queue: (testOn) => world.call('status', ISSUE, 'readytest', '--test-on', testOn),
    /** Turns the section ux on in a world that began without it. */
    turnOn: () => useConfig({ ...config(), ux: uxSection(UX) }),
    solo: () => world.call('ready', ISSUE, PR, '--solo'),
    stored: () => (existsSync(folder) ? readdirSync(folder) : []),
    hasFolder: () => existsSync(folder),
    storedPath: () => join(folder, readdirSync(folder)[0]),
    /** What a refused step must leave as it was. */
    traces: () => ({ stored: existsSync(folder) ? readdirSync(folder) : [], qa: world.events('qa').length, comments: github.comments.length, status: github.board.get(ISSUE) }),
    checksRun: () => github.commands.filter((line) => /^(node|flutter) /.test(line)),
    summaries: () => world.cards().map(({ summary }) => summary),
  });
}

/** The two ways a report comes in: a desktop tester's, and the reviewer's in a team with no testers. */
export const WAYS = [
  { way: 'test-done desktop', source: 'desktop', options: { testers: ['desktop'] }, prepare: (world) => world.inTest('desktop'), give: (world, result, content) => world.done('desktop', result, content) },
  { way: 'verdict', source: 'reviewer', options: {}, prepare: () => {}, give: (world, result, content) => world.verdict(result, content) },
];
