// What the output of the script proves of a run: the marked lines of wrappers/proof.mjs taken out of it, and the answer of the contract they give.

import { span } from '../../../run.mjs';

const CAPACITY = 'command';
const ENTRYPOINT_MARK = 'autopilot-entrypoint: ';
const START = 'start';
const END = /^end:(\d+):(\d+)$/;
const NOT_STARTED = /\bspawn\b.* E[A-Z0-9]+$/;

/** The lines of `text` without the marked ones, whose rests go into `marked`. */
function ownLines(text, prefix, marked) {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.flatMap((line) => {
    const at = line.indexOf(prefix);
    if (at === -1) return [line];
    marked.push(line.slice(at + prefix.length).trimEnd());
    return at > 0 ? [line.slice(0, at)] : [];
  });
}

/** The output of a script parted by the `mark` of its run: the `lines` of stdout and then of stderr, whether the command `started`, and its `ends` as `{ exitCode, containerMs }`. */
export function provenOutput({ stdout = '', stderr = '' }, mark) {
  const marked = [];
  const streams = [stdout, stderr].map((text) => ownLines(text, `autopilot-proof-${mark}:`, marked));
  const ends = marked.map((rest) => END.exec(rest)).filter(Boolean).map(([, exitCode, ms]) => ({ exitCode: Number(exitCode), containerMs: Number(ms) }));
  return { streams, lines: streams.flat(), started: ends.length > 0 || marked.includes(START), ends };
}

const lastOf = (lines) => lines.map((line) => line.trimEnd()).filter(Boolean).at(-1);

/** How the script ended, in the words of a reason. */
const endWords = ({ status }) => (Number.isInteger(status) ? `ended with ${status}` : 'was ended by a signal');

const isLimitLine = (line, limitMs) => line === `${ENTRYPOINT_MARK}the limit of ${Math.ceil(limitMs / 1000)} seconds was reached`;

function endAnswer([end, ...others]) {
  const other = others.find(({ exitCode }) => exitCode !== end.exitCode);
  return other ? { refused: `the script printed two ends of the check, with ${end.exitCode} and with ${other.exitCode}` } : { ...end, readable: true };
}

function startedAnswer(result, { streams }, { limitMs, capMs }) {
  if (streams.some((lines) => isLimitLine(lastOf(lines), limitMs))) return { timedOut: true, ranMs: limitMs };
  if (result.timedOut) return { timedOut: true, ranMs: capMs };
  return { refused: `the script ${endWords(result)} before the check's end was seen` };
}

function unstartedAnswer(result, { lines }, { capMs, mask }) {
  const shown = mask.clean(lines.join('\n')).split('\n').map((line) => line.trimEnd());
  const own = shown.filter((line) => line.startsWith(ENTRYPOINT_MARK)).at(-1);
  if (own) return { refused: own };
  if (result.timedOut) return { refused: `the script was ended ${span(capMs, capMs)} after its start and the check never started` };
  const last = lastOf(shown);
  if (result.status === null && NOT_STARTED.test(last ?? '')) return { refused: `the script could not be started: ${last}` };
  return { refused: `the script ${endWords(result)} before the check started${last ? `: ${last}` : ''}` };
}

/** The answer of the contract for the script that ended as `result` on a run limited to `limitMs` and ended by the kit at `capMs`: a pass or a fail only from an end line with the `mark` of the run. */
export function answerOf(result, { mark, ...limits }) {
  const output = provenOutput(result, mark);
  if (!output.started) return { lines: output.lines, ...unstartedAnswer(result, output, limits) };
  return { lines: output.lines, capacity: CAPACITY, ...(output.ends.length > 0 ? endAnswer(output.ends) : startedAnswer(result, output, limits)) };
}
