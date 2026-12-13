// The line of the project's .gitignore that keeps the kit's run state in .autopilot/ out of git: whether it is missing, and the write that adds it.

import { git, lines } from '../git.mjs';
import { ignoreRules, onDisk } from '../project.mjs';

const IGNORE_FILE = '.gitignore';
const STATE_FOLDER = '.autopilot/';
const PROBE = `${STATE_FOLDER}kit-probe`;
const NO_MATCH = 1;
const LF = 0x0a;

/** Whether the project's root .gitignore ignores the state folder; where git cannot answer, the exact line in `bytes` decides. */
function isIgnored(root, bytes) {
  const asked = git(['-c', 'core.excludesFile=', 'check-ignore', '--verbose', '--no-index', '-z', '--stdin'], { cwd: root, input: `${PROBE}\0` });
  if (!asked.ok && asked.status !== NO_MATCH) return String(bytes).split(/\r?\n/).includes(STATE_FOLDER);
  return ignoreRules(asked.stdout).some(({ source, pattern }) => source === IGNORE_FILE && !pattern.startsWith('!'));
}

function withLine(bytes) {
  const lastEnd = bytes.lastIndexOf(LF);
  const lineEnd = lastEnd > 0 && bytes[lastEnd - 1] === 0x0d ? '\r\n' : '\n';
  const closed = bytes.length === 0 || lastEnd === bytes.length - 1;
  return Buffer.concat([bytes, Buffer.from(`${closed ? '' : lineEnd}${STATE_FOLDER}${lineEnd}`)]);
}

function trackedNotes(root) {
  const tracked = lines(git(['ls-files', '-z', '--', STATE_FOLDER], { cwd: root }).stdout, '\0');
  return tracked.length === 0 ? [] : [`${STATE_FOLDER} holds files git tracks, which the line does not untrack: ${tracked.join(', ')}; untrack them with git rm -r --cached .autopilot`];
}

/** Adds to `plan` the line that ignores the state folder and what the run prints about it, or to `problems` why it cannot be added. */
export function ignoreStateFolder(root, plan, problems) {
  const disk = onDisk(root, IGNORE_FILE);
  if (disk.kind === 'other') {
    problems.push(`${IGNORE_FILE} is a folder or lies under a file in the project`);
    return;
  }
  const bytes = disk.bytes ?? Buffer.alloc(0);
  if (isIgnored(root, bytes)) return;
  plan.writes.push({ path: IGNORE_FILE, bytes: withLine(bytes), executable: false, planned: disk.bytes ?? null });
  plan.notes.push(`ignored ${STATE_FOLDER} in ${IGNORE_FILE}`, ...trackedNotes(root));
}
