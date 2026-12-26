// The arguments of `launch` as one of its three calls, and the file of the Lead that goes into the brief.

import { readFileSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { config } from '../../config/active.mjs';
import { secretHider } from '../../checks/remote/masker.mjs';
import { secretFileMatcher } from '../../resources/secrets/files.mjs';
import { ROUND_KINDS } from '../rounds.mjs';
import { OUTCOMES } from './passes.mjs';

const USAGE = `Usage: launch <issue> <role> [--round <${ROUND_KINDS.join('|')}>] [--add-file <file>] | launch <issue> <role> --started <agent id> | launch <issue> --ended <agent id> <${OUTCOMES.join('|')}>.`;
const NUMBER = /^[1-9]\d*$/;
const AGENT_ID = /^\w[\w.-]*$/;
const OPTIONS = { '--round': 'kind', '--add-file': 'file' };

const refusal = { reason: USAGE };

function optionsOf(words) {
  const options = {};
  for (let at = 0; at < words.length; at += 2) {
    const name = Object.hasOwn(OPTIONS, words[at]) ? OPTIONS[words[at]] : null;
    const value = words[at + 1];
    if (!name || name in options || !value || value.startsWith('--')) return null;
    options[name] = value;
  }
  return options;
}

/** The call as `{issue, ended, outcome}`, `{issue, role, started}` or `{issue, role, kind, file}`, or the usage as its `reason`. */
export function callOf([number, second, ...rest]) {
  if (!NUMBER.test(number ?? '') || !second) return refusal;
  const issue = Number(number);
  if (second === '--ended') {
    const [ended, outcome] = rest;
    return rest.length === 2 && AGENT_ID.test(ended) && OUTCOMES.includes(outcome) ? { issue, ended, outcome } : refusal;
  }
  if (second.startsWith('--')) return refusal;
  if (rest[0] === '--started') return rest.length === 2 && AGENT_ID.test(rest[1]) ? { issue, role: second, started: rest[1] } : refusal;
  const options = optionsOf(rest);
  return options ? { issue, role: second, ...options } : refusal;
}

const pathBytes = (path) => Buffer.from(path.replaceAll('\\', '/'), 'utf8').toString('latin1');

/** Whether the file is one of `secretFiles`, in the main folder or in the worktree of the task. */
function isSecretFile(file, folders) {
  const isSecret = secretFileMatcher(config().secretFiles);
  return folders.some((folder) => isSecret(pathBytes(relative(folder, resolve(file)))));
}

function secretIn(text, env) {
  const { secretVariables, service } = config();
  return [...secretVariables, service.tokenVariable].find((name) => {
    const hider = secretHider();
    hider.hide(env[name]);
    return hider.clean(text) !== text;
  });
}

/** The text of the Lead's file as `{text}`, empty when none is given, or the `reason` it is not taken: not readable, empty, a secret file, or a text that holds a secret. */
export function addedText(file, folders, env = process.env) {
  if (file === undefined) return { text: '' };
  if (config().secretFiles.length > 0 && isSecretFile(file, folders)) return { reason: `The file ${basename(file)} is one of secretFiles, so it is not put into a brief.` };
  let text;
  try {
    text = readFileSync(file, 'utf8').trim();
  } catch (error) {
    return { reason: `The file ${file} to add is not readable: ${error.code ?? error.message}.` };
  }
  if (text === '') return { reason: `The file ${file} to add is empty.` };
  const secret = secretIn(text, env);
  return secret ? { reason: `The file ${file} holds the value of ${secret}, and a brief holds no secret.` } : { text };
}
