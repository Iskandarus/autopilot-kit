// Hands an install or an update over to the installer of the tag it moves to, when that tag holds the hand-over contract and its installer is not this one.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal, refuse } from '../git.mjs';

const MARKER = 'scripts/autopilot/kit/hand-over/contract.json';
const INSTALLER = 'scripts/autopilot/kit/kit.mjs';
const INSTALLER_FILES = 'scripts/autopilot/';
const CONTRACT = JSON.parse(readFileSync(new URL('./contract.json', import.meta.url), 'utf8'));
const INSTALLER_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

const byTag = (tag) => `planned by the installer of ${tag}`;
const byThis = (tag, reason) => `planned by this installer, not by the installer of ${tag}: ${reason}`;

function bytesHere(path) {
  try {
    return readFileSync(join(INSTALLER_ROOT, path));
  } catch {
    return null;
  }
}

const installerFiles = (fetched) => [...fetched.kit].filter(([path]) => path.startsWith(INSTALLER_FILES));

const isThisInstaller = (fetched) => installerFiles(fetched).every(([path, entry]) => bytesHere(path)?.equals(entry.bytes) === true);

/** Who plans the move to `tag`: `{line, own}` when this installer is the tag's, `{line}` when it plans for the tag (none for a tag with neither the marker nor an installer), or `{handOver: true}`. */
function planner(fetched, tag) {
  const installer = fetched.kit.has(INSTALLER);
  if (!fetched.kit.has(MARKER)) return { line: installer ? byThis(tag, 'it predates the hand-over') : null };
  if (!installer) return { line: byThis(tag, 'it ships no installer') };
  if (isThisInstaller(fetched)) return { line: byTag(tag), own: true };
  return { handOver: true };
}

/** The options the installer of the tag takes, by the contract it ships. */
function optionsTaken(fetched) {
  try {
    const { options } = JSON.parse(String(fetched.kit.get(MARKER).bytes));
    return Array.isArray(options) ? options : [];
  } catch {
    return [];
  }
}

function writeInstaller(fetched, staging) {
  const copy = join(staging, 'installer');
  for (const [path, entry] of installerFiles(fetched)) {
    const target = join(copy, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, entry.bytes);
  }
  writeFileSync(join(copy, CONTRACT.handedOver), '');
  return join(copy, INSTALLER);
}

/** The answer of the tag's installer when it takes the command, else `{line}`, the planner line this installer ends its own answer with. */
export function handOver({ mode, source, tag, root, flags, fetched, staging, executable = process.execPath }) {
  const choice = planner(fetched, tag);
  if (existsSync(join(INSTALLER_ROOT, CONTRACT.handedOver)) && !choice.own) refuse(`the tag ${tag} of ${source} changed while it was handed over: run the command again`);
  if (!choice.handOver) return { line: choice.line };
  const taken = optionsTaken(fetched);
  const refused = flags.filter((flag) => !taken.includes(flag));
  if (refused.length > 0) throw new Refusal(refused.map((flag) => `the installer of ${tag} does not take ${flag}: run the update without it`));
  const words = { '<mode>': mode, '<source>': source, '<tag>': tag, '<root>': root };
  const args = [...CONTRACT.command.map((word) => words[word] ?? word), ...flags];
  const child = spawnSync(executable, [writeInstaller(fetched, staging), ...args], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (child.error && !child.pid) return { line: byThis(tag, `it could not be started (${child.error.message})`) };
  return { answer: { code: child.status ?? 1, out: [], err: [] } };
}
