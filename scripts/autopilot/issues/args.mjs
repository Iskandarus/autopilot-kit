// The arguments and the text file of the issue steps.

import { readFileSync } from 'node:fs';

const NUMBER = /^[1-9]\d*$/;

/** The issue number of the arguments, or the usage as a reason. */
export function issueNumber(args, usage) {
  const [number, ...rest] = args;
  if (!NUMBER.test(number ?? '') || (usage.includes('--body-file') ? rest.length !== 2 || rest[0] !== '--body-file' : rest.length > 0)) return { reason: `Usage: ${usage}.` };
  return { number: Number(number) };
}

/** The issue number and whether `flag` follows it, or the usage as a reason. */
export function issueWithFlag(args, usage, flag) {
  const [number, ...rest] = args;
  if (!NUMBER.test(number ?? '') || rest.length > 1 || (rest.length === 1 && rest[0] !== flag)) return { reason: `Usage: ${usage}.` };
  return { number: Number(number), flagged: rest.length === 1 };
}

/** The text of the file named after `--body-file`, or a reason when it is missing, unreadable or only whitespace. */
export function bodyOf(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    return { reason: `The body file ${file} is not readable: ${error.code ?? error.message}.` };
  }
  return text.trim() === '' ? { reason: `The body file ${file} is empty, so nothing was sent.` } : { text };
}

/** The last lines of an error's message, for a reason. */
export const reasonOf = (error) => error.message.trim().split('\n').slice(-3).join('\n').slice(0, 800);
