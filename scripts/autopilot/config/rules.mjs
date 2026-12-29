// The optional fields the autopilot skill reads from the configuration: a role's model or tier and its review, the testers, the security paths, the secret files, the number of tasks at once, the handoff threshold, the bans the project lifts, the merges without the owner's press, the release section and the section of the UX reports.

import { GROUP, KIND } from './devices/lists.mjs';
import { flag, folder, list, object, pattern, refuse, text, whole } from './fields.mjs';
import { DEFAULT_RUNTIME, runtimeOf, runtimes } from '../runtime/registry.mjs';
import { TIERS } from '../runtime/tiers.mjs';

const NAME = /^[a-z][a-z0-9-]*$/;
const MODELS = ['haiku', 'sonnet', 'opus'];
const REVIEWS = ['lead', 'reviewer'];

function oneOf(value, field, allowed, fallback) {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) refuse(field, `must be ${allowed.slice(0, -1).join(', ')} or ${allowed.at(-1)}`);
  return value;
}

/** The optional `handoffTokens`: a whole number of tokens above 0, or `null` when unset. */
export function handoffTokens(value) {
  if (value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < 1) refuse('handoffTokens', 'must be a whole number of tokens above 0');
  return value;
}

export const ROLE_KEYS = ['model', 'tier', 'review'];

/** The `model` of a role, or the `tier` it writes in its place, and its `review`. */
export function roleRules(role, field) {
  if (role.model !== undefined && role.tier !== undefined) refuse(field, 'names both model and tier: keep one');
  return {
    ...(role.tier === undefined ? { model: oneOf(role.model, `${field}.model`, MODELS, 'sonnet') } : { tier: oneOf(role.tier, `${field}.tier`, TIERS) }),
    review: oneOf(role.review, `${field}.review`, REVIEWS, 'reviewer'),
  };
}

export function testers(value = {}, agents, roleNames, deviceKind) {
  const owners = new Map();
  return Object.fromEntries(Object.entries(object(value, 'testers')).map(([group, tester]) => {
    const field = `testers.${group}`;
    text(group, field, NAME);
    if (roleNames.includes(group)) refuse(field, 'is also a role');
    if (group === GROUP.BROWSER && deviceKind !== KIND.BROWSER) refuse(field, 'needs deviceCheck.kind browser');
    object(tester, field, ['agent', 'description']);
    text(tester.agent, `${field}.agent`);
    if (!(tester.agent in agents)) refuse(`${field}.agent`, 'is not in agents');
    if (owners.has(tester.agent)) refuse(`${field}.agent`, `repeats an agent of testers.${owners.get(tester.agent)}`);
    owners.set(tester.agent, group);
    return [group, { agent: tester.agent, description: text(tester.description, `${field}.description`) }];
  }));
}

export const securityPaths = (value = []) => list(value, 'securityPaths', (item, field) => {
  object(item, field, ['name', 'paths']);
  return { name: text(item.name, `${field}.name`), paths: list(item.paths, `${field}.paths`, pattern) };
}, { empty: true });

export const DEFAULT_AT_ONCE = 3;

export function tasks(value = {}) {
  object(value, 'tasks', ['atOnce']);
  return { atOnce: value.atOnce === undefined ? DEFAULT_AT_ONCE : whole(value.atOnce, 'tasks.atOnce') };
}

function secretEntry(value, field) {
  folder(value, field);
  if (value.split('/').every((segment) => segment === '' || segment === '.')) refuse(field, 'names no file or folder');
  return value;
}

export const secretFiles = (value = []) => list(value, 'secretFiles', secretEntry, { empty: true });

/** The bans of the kit's settings a project may lift, each with the deny entries it takes out. */
export const LIFTABLE = Object.freeze({ 'gh api': Object.freeze(['Bash(gh api *)']) });

const liftable = Object.keys(LIFTABLE).map((name) => `"${name}"`).join(', ');

function liftedBan(value, field) {
  if (typeof value !== 'string' || !Object.hasOwn(LIFTABLE, value)) refuse(field, `is not a ban the kit can lift; it can lift ${liftable}`);
  return value;
}

export const liftedBans = (value = []) => [...new Set(list(value, 'liftedBans', liftedBan, { empty: true }))];

export const AUTO_MERGE_OFF = Object.freeze({ enabled: false, maxChangedLines: 800, ownerPaths: Object.freeze([]) });

function ownerPath(value, field) {
  folder(value, field);
  if (value.includes('*')) refuse(field, 'is not a path or a folder/');
  return value;
}

/** The optional `autoMerge`: off, at most 800 changed lines of code and no owner paths of the project's own unless set, with `generated`, the paths of generated files, and `agreedSecurityPaths`, whether a plan may agree security paths, each there only when it is written. */
export function autoMerge(value) {
  if (value === undefined) return { ...AUTO_MERGE_OFF, ownerPaths: [] };
  object(value, 'autoMerge', ['enabled', 'maxChangedLines', 'ownerPaths', 'generated', 'agreedSecurityPaths']);
  return {
    enabled: value.enabled === undefined ? AUTO_MERGE_OFF.enabled : flag(value.enabled, 'autoMerge.enabled'),
    maxChangedLines: value.maxChangedLines === undefined ? AUTO_MERGE_OFF.maxChangedLines : whole(value.maxChangedLines, 'autoMerge.maxChangedLines'),
    ownerPaths: list(value.ownerPaths ?? [], 'autoMerge.ownerPaths', ownerPath, { empty: true }),
    ...(value.generated === undefined ? {} : { generated: list(value.generated, 'autoMerge.generated', pattern, { empty: true }) }),
    ...(value.agreedSecurityPaths === undefined ? {} : { agreedSecurityPaths: flag(value.agreedSecurityPaths, 'autoMerge.agreedSecurityPaths') }),
  };
}

/** The optional `release`: `{tellNumber, askBeforeRelease, way}`, with `way` null when the project names none. */
export function releaseSection(value = {}) {
  object(value, 'release', ['tellNumber', 'askBeforeRelease', 'way']);
  return {
    tellNumber: value.tellNumber === undefined ? true : flag(value.tellNumber, 'release.tellNumber'),
    askBeforeRelease: value.askBeforeRelease === undefined ? true : flag(value.askBeforeRelease, 'release.askBeforeRelease'),
    way: value.way === undefined ? null : text(value.way, 'release.way'),
  };
}

/** The optional `flow`, the switches of what the code decides in the flow of a task, each off unless set: `review`, the review verdict `ready` requires, `next`, the action `next` names for each row, and `launch`, the step that prepares the launch of an agent, there only when it is written. */
export function flowSection(value = {}) {
  object(value, 'flow', ['review', 'next', 'launch']);
  return {
    review: value.review === undefined ? false : flag(value.review, 'flow.review'),
    next: value.next === undefined ? false : flag(value.next, 'flow.next'),
    ...(value.launch === undefined ? {} : { launch: flag(value.launch, 'flow.launch') }),
  };
}

const UX_FILES = Object.freeze({ profile: 'docs/ux/profile.md', rules: 'docs/ux/rules.md', platform: 'docs/ux/platform.md' });

function projectFile(value, field) {
  text(value, field);
  if (/^[A-Za-z]:|\\/.test(value) || value.split('/').some((part) => ['', '.', '..'].includes(part))) refuse(field, 'must be a file inside the project');
  return value;
}

/** The optional `ux`: the paths of the UI and the project's own files of the UX rules, or null, which turns the gate of the UX reports off. */
export function uxSection(value) {
  if (value === undefined) return null;
  object(value, 'ux', ['paths', ...Object.keys(UX_FILES)]);
  const files = Object.entries(UX_FILES).map(([name, usual]) => [name, value[name] === undefined ? usual : projectFile(value[name], `ux.${name}`)]);
  return { paths: list(value.paths, 'ux.paths', pattern), ...Object.fromEntries(files) };
}

const printedRole = ({ folders, model, tier, review }, { tiers }) => (tier === undefined ? { folders, model, review } : { folders, model: tiers[tier].model, tier, review });

/** What `start` prints for the skill: the roles with their folders, model, written tier and review, the testers, the security paths and the secret files. */
export const projectBlock = ({ roles, testers: groups, securityPaths: security, secretFiles: secrets, runtime }) => ({
  roles: Object.fromEntries(Object.entries(roles).map(([name, role]) => [name, printedRole(role, runtimeOf({ runtime }))])),
  testers: groups,
  securityPaths: security,
  secretFiles: secrets,
});

/** The name of the runtime the sessions of the project run in, `claude-code` when the project names none. */
export function runtimeField(value = DEFAULT_RUNTIME) {
  if (!runtimes.has(value)) refuse('runtime', `must be ${[...runtimes.keys()].map((name) => `"${name}"`).join(' or ')}`);
  return value;
}
