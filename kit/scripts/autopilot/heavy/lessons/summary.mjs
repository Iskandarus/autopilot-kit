// Reads how many tests a run ran and failed from the summary its tool prints, or none when it printed none.

import { basename, extname } from 'node:path';

const lastMatch = (text, pattern) => [...text.matchAll(pattern)].at(-1) ?? null;

function nodeRun(text) {
  const ran = lastMatch(text, /^\S tests (\d+)\s*$/gm);
  const failed = lastMatch(text, /^\S fail (\d+)\s*$/gm);
  return ran && failed ? { ran: Number(ran[1]), failed: Number(failed[1]) } : null;
}

function flutterRun(text) {
  const line = lastMatch(text, /^\d+:\d+ \+(\d+)(?: ~\d+)?(?: -(\d+))?: (?:Some tests failed|All tests passed)/gm);
  if (!line) return null;
  const failed = Number(line[2] ?? 0);
  return { ran: Number(line[1]) + failed, failed };
}

function pytestRun(text) {
  const line = lastMatch(text, /^(?:=+ )?(\d+ [^\n]*?) in [\d.]+s(?: \([\d:]+\))?(?: =+)?[ \t]*$/gm);
  if (!line) return null;
  const count = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(line[1])?.[1] ?? 0);
  const failed = count('failed') + count('error');
  return { ran: count('passed') + failed, failed };
}

const nameOf = (command) => basename(String(command ?? ''), extname(String(command ?? '')));

function readerOf({ command, args = [] }) {
  const name = nameOf(command);
  if (name === 'node' && args.includes('--test')) return nodeRun;
  if (name === 'flutter' && args[0] === 'test') return flutterRun;
  if (name === 'pytest' || ((name === 'python' || name === 'python3') && args.includes('pytest'))) return pytestRun;
  return null;
}

/** `{ran, failed}` from the summary of a run of `check` in `text`, or null when the tool has no reader or printed no summary. */
export function testRun(check, text) {
  return readerOf(check ?? {})?.(String(text ?? '')) ?? null;
}
