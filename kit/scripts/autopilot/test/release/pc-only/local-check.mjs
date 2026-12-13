// Keeps the local check of checks.always true to the list of one-platform tests: it runs, by name, the files of the rows skipped off Windows or without .git, and the suite stands beside it unmarked.

import { rowsOf } from './list.mjs';

const CONFIG = 'autopilot.config.json';
const LIST = 'pc-only-tests.md';
const SUITE_RUN = ['node', '--test', 'kit/scripts/**/*.test.mjs'];
const NEEDS_THIS_COMPUTER = ['off Windows', 'no .git'];
const GLOB = /[*?[\]{}]/;

const sameRun = (run, expected) => Array.isArray(run) && run.length === expected.length && run.every((word, index) => word === expected[index]);

const duplicates = (names) => [...new Set(names.filter((name, index) => names.indexOf(name) !== index))];

function localCheckFindings(local, suite, wanted, files) {
  const found = [];
  if (!local.ownTemp) found.push(`${CONFIG}: the local check "${local.name}" has no ownTemp: true`);
  if (suite && local.name === suite.name) found.push(`${CONFIG}: the local check and the suite share the name "${local.name}"`);
  const run = Array.isArray(local.run) ? local.run : [];
  if (run[0] !== 'node' || run[1] !== '--test' || run.length < 3) {
    return [...found, `${CONFIG}: the run of the local check "${local.name}" is not node --test with test files`];
  }
  const listed = run.slice(2);
  for (const file of listed.filter((word) => GLOB.test(word))) found.push(`${CONFIG}: the local check runs the pattern ${file}, not a file by name`);
  for (const file of duplicates(listed)) found.push(`${file} is run twice by the local check`);
  for (const file of wanted.filter((name) => !listed.includes(name))) found.push(`${file} has a row off Windows or no .git in ${LIST} and the local check does not run it`);
  for (const file of listed.filter((name) => !wanted.includes(name) && !GLOB.test(name))) found.push(`${file} is run by the local check and has no row off Windows or no .git in ${LIST}`);
  for (const file of listed.filter((name) => !GLOB.test(name) && !files.includes(name))) found.push(`${file} is run by the local check and is not a test file in the tree`);
  return found;
}

/** The findings of the check as sentences naming the file; none means the local check and the list agree. `files` are the test files of the tree. */
export function localCheckProblems({ config, markdown, files }) {
  const always = config?.checks?.always ?? [];
  const found = [];
  const rows = rowsOf(markdown);
  const wanted = [...new Set(rows.filter(({ when }) => NEEDS_THIS_COMPUTER.includes(when)).map(({ file }) => file))].sort();
  for (const file of wanted.filter((name) => !files.includes(name))) found.push(`${file} has a row in ${LIST} and is not a test file in the tree`);

  const suite = always.find((check) => sameRun(check.run, SUITE_RUN));
  if (!suite) found.push(`${CONFIG}: no check of checks.always runs the whole suite as ${SUITE_RUN.join(' ')}`);
  else if (suite.local) found.push(`${CONFIG}: the suite "${suite.name}" is marked local and would never go to the cloud`);

  const marked = always.filter((check) => check.local === true);
  if (marked.length === 0) found.push(`${CONFIG}: no check of checks.always is marked local`);
  if (marked.length > 1) found.push(`${CONFIG}: ${marked.length} checks of checks.always are marked local, not one`);
  if (marked.length > 0) found.push(...localCheckFindings(marked[0], suite, wanted, files));
  return found;
}
