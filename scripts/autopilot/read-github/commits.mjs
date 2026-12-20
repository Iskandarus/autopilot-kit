// The hold of the step `read` on the addresses that carry commits: a commit message is shown for who could push the commit, never for the author it names; any other gets `message: ""` and `messageHeld: true`, its signature data emptied.

import { restRead } from '../gh-rest/rest.mjs';
import { lastLine, must } from '../shell.mjs';

const REPOSITORY = /^repos\/[^/]+\/[^/]+\//;
const OF_A_PULL = /^(?:pulls\/(\d+)\/commits|issues\/(\d+)\/timeline)$/;
const OF_THE_REPOSITORY = /^(?:commits(?:\/[^/]+)?|compare\/.+|actions\/runs(?:\/\d+)?)$/;
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const SIGNATURE_TEXTS = ['payload', 'signature'];

const tailOf = (endpoint) => endpoint.replace(REPOSITORY, '');

/** True for an address whose answer can hold commit messages. */
export const holdsMessages = (endpoint) => OF_A_PULL.test(tailOf(endpoint)) || OF_THE_REPOSITORY.test(tailOf(endpoint));

const shaOf = (item) => [item.sha, item.id].find((value) => typeof value === 'string' && SHA.test(value)) ?? null;

function withoutText(item) {
  const emptied = { ...item, message: '', messageHeld: true };
  if (!item.verification || typeof item.verification !== 'object') return emptied;
  const texts = SIGNATURE_TEXTS.filter((name) => item.verification[name]).map((name) => [name, '']);
  return { ...emptied, verification: { ...item.verification, ...Object.fromEntries(texts) } };
}

/** A copy of `value` with every commit message `shows(sha)` refuses held; the sha is null for a message that names no commit. */
function walk(value, shows, outerSha = null) {
  if (Array.isArray(value)) return value.map((item) => walk(item, shows));
  if (!value || typeof value !== 'object') return value;
  const sha = shaOf(value) ?? outerSha;
  const copy = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner, shows, key === 'commit' ? sha : null)]));
  return copy.message === undefined || copy.message === null || shows(sha) ? copy : withoutText(copy);
}

const refusal = (error) => (error instanceof SyntaxError ? 'the answer is not JSON' : lastLine({ stderr: error.message }));

const trustsNone = (why, error) => ({ shows: () => false, warning: `Every commit message is held, since ${why}: ${refusal(error)}` });

function pullTrust(root, number) {
  try {
    const { head, base } = restRead(root, `repos/{owner}/{repo}/pulls/${number}`);
    const own = Number.isInteger(base?.repo?.id) && head?.repo?.id === base.repo.id;
    return { shows: () => own, warning: null };
  } catch (error) {
    return trustsNone(`the repositories of pull request ${number} could not be read`, error);
  }
}

const gitLines = (root, args, input) => must('git', args, { cwd: root, input, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } }).split('\n');

/** Trusts the commits on the branches of origin as this clone last fetched them. */
function originTrust(root, shas) {
  try {
    const types = new Map(gitLines(root, ['cat-file', '--batch-check'], `${shas.join('\n')}\n`).map((line) => line.split(' ', 2)));
    const known = shas.filter((sha) => types.get(sha) === 'commit');
    const elsewhere = new Set(known.length === 0 ? [] : gitLines(root, ['rev-list', ...known, '--not', '--remotes=origin']));
    const onOrigin = new Set(known.filter((sha) => !elsewhere.has(sha)));
    return { shows: (sha) => onOrigin.has(sha), warning: null };
  } catch (error) {
    return trustsNone('git could not say which commits are on the branches of origin', error);
  }
}

function trustOf(root, endpoint, shas) {
  const pull = OF_A_PULL.exec(tailOf(endpoint));
  return pull ? pullTrust(root, pull[1] ?? pull[2]) : originTrust(root, shas);
}

/** `{value, held, warning}`: the parsed answer with the message of every commit that is not trusted held, how many were held, and why the trust could not be read. */
export function heldMessages(root, endpoint, answer) {
  const asked = new Set();
  walk(answer, (sha) => asked.add(sha));
  if (asked.size === 0) return { value: answer, held: 0, warning: null };
  const { shows, warning } = trustOf(root, endpoint, [...asked].filter(Boolean));
  let held = 0;
  const value = walk(answer, (sha) => {
    if (shows(sha)) return true;
    held += 1;
    return false;
  });
  return { value, held, warning };
}
