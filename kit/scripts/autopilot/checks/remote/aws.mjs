// The AWS CLI calls of a remote check: each with the project's profile and region, its JSON parameters in file:// temp files, and its error as one masked line.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAsync } from '../../shell.mjs';

const CALL_MS = 2 * 60 * 1000;
const SIGNED_PARAMETER = /(X-Amz-(?:Credential|Signature|Security-Token)=)[^&\s"']+/gi;
const HIDDEN = '<hidden>';
const NO_ANSWER = 255;
const REASON_LENGTH = 300;
const CUT_PLACEHOLDER = /<[a-z]*$/i;
const CLI_SETTINGS = { AWS_PAGER: '', AWS_CLI_FILE_ENCODING: 'UTF-8', AWS_CLI_OUTPUT_ENCODING: 'UTF-8' };

const cutLine = (text) => String(text).split('\n').at(-1).slice(0, REASON_LENGTH);

/** Hides every string passed to `hide`, every signed parameter of a URL and what `hideNames` hides in the texts it cleans; `cut(text)` is the last line of a text as a reason takes it, with the names hidden before the cut, so no part of one is left. */
export function masker(hideNames = null) {
  const hidden = [];
  const clean = (text) => {
    const plain = hidden.reduce((value, secret) => value.split(secret).join(HIDDEN), String(text)).replace(SIGNED_PARAMETER, `$1${HIDDEN}`);
    return hideNames ? hideNames(plain) : plain;
  };
  const cleanCut = (text) => {
    const line = clean(String(text).split('\n').at(-1));
    return line.length > REASON_LENGTH ? line.slice(0, REASON_LENGTH).replace(CUT_PLACEHOLDER, '') : line;
  };
  return {
    hide(secret) {
      if (secret) hidden.push(secret);
    },
    clean,
    cut: hideNames ? cleanCut : cutLine,
  };
}

/** True when the service's answer is unknown: no exit status, a timeout, or the CLI's exit 255. */
const lostAnswer = (result) => result.status === null || result.timedOut || result.status === NO_ANSWER;

function parsed(stdout) {
  try {
    return { json: JSON.parse(stdout) };
  } catch {
    return null;
  }
}

/** The caller of `aws` for `remote`, writing JSON parameters into `folder` and cleaning every error with `mask`. */
export function awsCaller(remote, folder, mask) {
  const scope = ['--profile', remote.profile, '--region', remote.region, '--output', 'json'];
  const env = { ...process.env, ...CLI_SETTINGS };
  let files = 0;
  const call = async (args, { json = false, timeoutMs = CALL_MS } = {}) => {
    const result = await runAsync('aws', [...args, ...scope], { env, timeoutMs, endTree: true });
    if (!result.ok) return { ok: false, reason: mask.clean(mask.cut((result.stderr || result.stdout).trim()) || `aws ${args.slice(0, 2).join(' ')} failed with ${result.status}`), stderr: result.stderr ?? '', lost: lostAnswer(result) };
    if (!json) return { ok: true, text: (result.stdout ?? '').trim() };
    const answer = parsed(result.stdout);
    return answer ? { ok: true, ...answer } : { ok: false, reason: `aws ${args.slice(0, 2).join(' ')} answered with no JSON.`, lost: true };
  };
  call.parameter = (value) => {
    files += 1;
    const path = join(folder, `parameter-${files}.json`);
    writeFileSync(path, JSON.stringify(value));
    return `file://${path}`;
  };
  return call;
}
