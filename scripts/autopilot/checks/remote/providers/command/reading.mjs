// What the output of the script proves of a run: the marked lines of wrappers/proof.mjs taken out of it, and the answer of the contract they give.

import { span } from '../../../run.mjs';

const CAPACITY = 'command';
const ENTRYPOINT_MARK = 'autopilot-entrypoint: ';
const START = 'start';
const END = /^end:(\d+):(\d+)$/;
const NOT_STARTED = /^spawn .*\bE[A-Z0-9]+$/;
const HEAD_CUT = /^\[the first \d+ bytes of \w+ were cut, the last \d+ are kept\]$/;
const SUPERVISOR_NOTE = new RegExp(`(?:${[
  'the output was still held open (?:after the check exited|by )',
  'no process holding the output open was found under ',
  'the tree of .*, which held the output open, ',
  'the tree of the check was ended on its time limit: ',
  'the processes of the tree could not be listed before it was ended: ',
  'the check with pid \\d+ was still running after ',
].join('|')}).*$`);

const lastOf = (lines) => lines.map((line) => line.trimEnd()).filter(Boolean).at(-1);
const isEntrypointLine = (line) => line?.startsWith(ENTRYPOINT_MARK) ?? false;

/** The `lines` of a stream without the notes the supervisor of the script put behind them. */
function withoutNotes(lines) {
  const own = [...lines];
  while (own.length > 0 && SUPERVISOR_NOTE.test(own.at(-1))) {
    const rest = own.pop().replace(SUPERVISOR_NOTE, '');
    if (rest) own.push(rest);
  }
  return own;
}

/** One stream of the script: its `lines` without the marked ones, whose rests are in `marked`, the lines `beforeEnd` and `behindEnd` when the end of the check is in it, the lines the script has `said` itself, and whether its head was `cut`. */
function streamOf(text, prefix) {
  const all = text.split('\n');
  if (all.at(-1) === '') all.pop();
  const lines = [];
  const marked = [];
  let beforeEnd = null;
  for (const line of all) {
    const at = line.indexOf(prefix);
    if (at !== 0) lines.push(at === -1 ? line : line.slice(0, at));
    if (at === -1) continue;
    marked.push(line.slice(at + prefix.length).trimEnd());
    if (END.test(marked.at(-1))) beforeEnd = [...lines];
  }
  const said = withoutNotes(lines);
  return { lines, marked, beforeEnd, behindEnd: beforeEnd && said.slice(beforeEnd.length), said, cut: HEAD_CUT.test(all[0] ?? '') };
}

/** The output of a script parted by the `mark` of its run: its two `streams`, the `lines` of stdout and then of stderr, whether the command `started`, whether a start `mayBeCut` off, which a whole stdout with words rules out, and its `ends` as `{ exitCode, containerMs }`. */
function provenOutput({ stdout = '', stderr = '' }, mark) {
  const streams = [stdout, stderr].map((text) => streamOf(text, `autopilot-proof-${mark}:`));
  const [out, err] = streams;
  const marked = streams.flatMap((stream) => stream.marked);
  const ends = marked.map((rest) => END.exec(rest)).filter(Boolean).map(([, exitCode, ms]) => ({ exitCode: Number(exitCode), containerMs: Number(ms) }));
  return { streams, lines: streams.flatMap(({ lines }) => lines), started: ends.length > 0 || marked.includes(START), mayBeCut: out.cut || (err.cut && !lastOf(out.said)), ends };
}

/** How the script ended, in the words of a reason. */
const endWords = ({ status }) => (Number.isInteger(status) ? `ended with ${status}` : 'was ended by a signal');

const isLimitLine = (line, limitMs) => line === `${ENTRYPOINT_MARK}the limit of ${Math.ceil(limitMs / 1000)} seconds was reached`;

/** Whether the answer `result` of a call says the system never started the script. */
export const neverStarted = ({ status, timedOut, stdout, stderr }) => status === null && !timedOut && !stdout && NOT_STARTED.test((stderr ?? '').trimEnd());

/** The entrypoint's own line on how the check ended, or null: right before the end or anywhere behind it where a stream holds the end, and the last one of a stream that does not, since the script may have said more. */
function entrypointLineOf(streams) {
  const own = streams.flatMap(({ beforeEnd, behindEnd, said }) => [lastOf(beforeEnd ?? []), lastOf((behindEnd ?? said).filter(isEntrypointLine))]);
  return own.find(isEntrypointLine) ?? null;
}

function endAnswer({ ends: [end, ...others], streams }) {
  const other = others.find(({ exitCode }) => exitCode !== end.exitCode);
  return other ? { refused: `the script printed two ends of the check, with ${end.exitCode} and with ${other.exitCode}` } : { ...end, readable: true, entrypoint: entrypointLineOf(streams) };
}

function unendedAnswer(result, { streams, started }, { limitMs, capMs }) {
  const last = streams.map(({ said }) => lastOf(said));
  if (last.some((line) => isLimitLine(line, limitMs))) return { timedOut: true, ranMs: limitMs };
  if (result.timedOut) return { timedOut: true, ranMs: capMs };
  const own = started ? undefined : last.find(isEntrypointLine);
  return { refused: own ?? `the script ${endWords(result)} before the check's end was seen` };
}

function unstartedAnswer(result, { streams }, { capMs, mask }) {
  const shown = mask.clean(streams.flatMap(({ said }) => said).join('\n')).split('\n').map((line) => line.trimEnd());
  const own = shown.filter(isEntrypointLine).at(-1);
  if (own) return { refused: own };
  if (result.timedOut) return { refused: `the script was ended ${span(capMs, capMs)} after its start and the check never started` };
  const last = lastOf(shown);
  if (neverStarted(result)) return { refused: `the script could not be started: ${last}` };
  return { refused: `the script ${endWords(result)} before the check started${last ? `: ${last}` : ''}` };
}

function verdictOf(result, output, limits) {
  if (output.ends.length > 0) return { capacity: CAPACITY, ...endAnswer(output) };
  if (output.started || output.mayBeCut) return { capacity: CAPACITY, ...unendedAnswer(result, output, limits) };
  return unstartedAnswer(result, output, limits);
}

/** The answer of the contract for the script that ended as `result` on a run limited to `limitMs` and ended by the kit at `capMs`: a pass or a fail only from an end line with the `mark` of the run. */
export function answerOf(result, { mark, ...limits }) {
  const output = provenOutput(result, mark);
  return { lines: output.lines, ...verdictOf(result, output, limits) };
}
