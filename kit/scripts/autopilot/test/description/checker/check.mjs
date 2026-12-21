// Reads a description of the kit against the kit's own files and answers its problems as `<place>: <item>`, none when it is true.

import { STATUS } from '../../../parallel/project.mjs';
import { formatProblems } from './format.mjs';
import { itemProblem, runNamesItem } from './items.mjs';

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const STATE_SOURCE = 'scripts/autopilot/kit/seed/state-folder.mjs';
const lines = (text) => text.split(/\r?\n/);

function heldProblems(tree, place, held, run) {
  if (typeof held !== 'string') return [`${place}: no held item`];
  const problem = itemProblem(tree, held);
  const problems = problem ? [`${place}: ${problem}`] : [];
  if (run !== undefined && !runNamesItem(run, held)) problems.push(`${place}: run ${run} lacks the name of ${held}`);
  return problems;
}

function capabilityProblems(tree, key, capability) {
  if (!isObject(capability)) return [];
  const problems = (capability.files ?? []).flatMap((item) => heldProblems(tree, key, item));
  for (const command of capability.commands ?? []) problems.push(...heldProblems(tree, key, command.held, command.run));
  if (key === 'board' && JSON.stringify(capability.words) !== JSON.stringify(STATUS)) problems.push('board: words differ from STATUS');
  return problems;
}

function cloudProblems(tree, place, clouds) {
  return clouds.flatMap(({ name, file, section }) => {
    if (!tree.isKitFile(file)) return [`${place}: ${file}`];
    const text = lines(tree.read(file));
    const title = text.find((line) => line.startsWith('# '));
    return [...(text.includes(`## ${section}`) ? [] : [`${place}: ${file}: text ${section}`]), ...(title === `# ${name}` ? [] : [`${place}: ${file}: title is not ${name}`])];
  });
}

function settingProblems(tree, setting, at) {
  const place = `settings[${at}]`;
  const problems = (setting.held ?? []).flatMap((item) => heldProblems(tree, place, item));
  return [...problems, ...cloudProblems(tree, place, setting.clouds ?? [])];
}

function stateProblems(tree, state) {
  return (Array.isArray(state) ? state : []).flatMap((folder) => {
    const named = typeof folder === 'string' && itemProblem(tree, `${STATE_SOURCE}: text const STATE_FOLDER = '${folder}'`) === null;
    return named ? [] : [`state: ${folder}: the kit names no such state folder`];
  });
}

/** The problems of `description` against `tree`, the format's limits first. */
export function checkDescription(description, tree) {
  const problems = formatProblems(description);
  if (problems.length > 0) return problems;
  const { install } = description;
  for (const item of install.seeds ?? []) {
    const problem = itemProblem(tree, item, { seed: true });
    if (problem) problems.push(`install: ${problem}`);
  }
  for (const item of install.files ?? []) problems.push(...heldProblems(tree, 'install', item));
  for (const [key, capability] of Object.entries(description.capabilities)) problems.push(...capabilityProblems(tree, key, capability));
  (description.beyond ?? []).forEach((part, at) => problems.push(...heldProblems(tree, `beyond[${at}]`, part.held, part.run)));
  (description.settings ?? []).forEach((setting, at) => problems.push(...settingProblems(tree, setting, at)));
  problems.push(...stateProblems(tree, description.state));
  return [...new Set(problems)];
}
