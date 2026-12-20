// Runs in the container, sent there as text with the command of `run cloud --out`: the command with no AUTOPILOT_OUTPUT_MARK in its environment, then, after its exit of 0, a line end, a marked start line and each output as marked lines of base64 and a line of its size and sha256.
//   node --input-type=module -e <this text> -- <["<output>",...]> <command> [<argument>...]

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { constants } from 'node:os';

const MOST_BYTES = 1048576;
const MOST_BYTES_IN_ALL = 5 * MOST_BYTES;
const CHUNK = 4096;
const MARK = 'autopilot-entrypoint: ';

const [list, file, ...args] = process.argv.slice(1);
const mark = process.env.AUTOPILOT_OUTPUT_MARK ?? '';
delete process.env.AUTOPILOT_OUTPUT_MARK;
let bytesInAll = 0;

function outputsOf() {
  try {
    const outputs = JSON.parse(list);
    return Array.isArray(outputs) && outputs.every((output) => typeof output === 'string') ? outputs : null;
  } catch {
    return null;
  }
}

function linesOf(path) {
  let bytes;
  try {
    const stat = lstatSync(path);
    if (!stat.isFile()) return ['fault:nofile'];
    if (stat.size > MOST_BYTES) return ['fault:large'];
    bytes = readFileSync(path);
  } catch ({ code }) {
    return [code === 'ENOENT' ? 'fault:missing' : 'fault:unreadable'];
  }
  if (bytes.length > MOST_BYTES) return ['fault:large'];
  if (bytesInAll + bytes.length > MOST_BYTES_IN_ALL) return ['fault:total'];
  bytesInAll += bytes.length;
  const text = bytes.toString('base64');
  const lines = [];
  for (let at = 0; at < text.length; at += CHUNK) lines.push(`data:${text.slice(at, at + CHUNK)}`);
  return [...lines, `end:${bytes.length}:${createHash('sha256').update(bytes).digest('hex')}`];
}

function printOutputs(outputs) {
  const print = (line) => process.stdout.write(`autopilot-output-${mark}:${line}\n`);
  process.stdout.write('\n');
  print('start');
  outputs.forEach((path, index) => linesOf(path).forEach((line) => print(`${index}:${line}`)));
}

function runThenPrint() {
  const outputs = outputsOf();
  if (!outputs || !file || !/^[0-9a-f]{32}$/.test(mark)) return [125, `${MARK}the outputs of the run were not given with a command and a mark`];
  const ran = spawnSync(file, args, { stdio: 'inherit' });
  if (ran.error) return [127, `${MARK}the command ${JSON.stringify(file)} could not be started (${ran.error.code})`];
  const code = ran.status ?? 128 + constants.signals[ran.signal];
  if (code === 0) printOutputs(outputs);
  return [code];
}

const [code, line] = runThenPrint();
if (line) console.error(line);
process.exitCode = code;
