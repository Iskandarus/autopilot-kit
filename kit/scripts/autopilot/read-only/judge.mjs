// Decides one PreToolUse call of a read-only skill: silent for a call that writes nothing outside the open folders, a denial for any other.

import { judgeCommand } from './commands.mjs';
import { hostForm, opensTo, placeOf, realFolder, rootOf, shown } from './paths.mjs';
import { ARGUMENTS_UNREADABLE, COMMAND_UNREADABLE, INPUT_UNREADABLE, Refused, fileTool, reason } from './reasons.mjs';
import { Scope } from './scope.mjs';
import { readCommand } from './shell/walk.mjs';

const FILE_TOOLS = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
const SHELL_TOOLS = { Bash: 'bash', Monitor: 'bash', PowerShell: 'powershell' };

const denial = (text) => `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: text } })}\n`;

/** The folders `--allow` names, or null when the arguments hold anything else. */
function allowedFolders(args) {
  const folders = [];
  for (let index = 0; index < args.length; index += 2) {
    if (args[index] !== '--allow' || typeof args[index + 1] !== 'string' || args[index + 1] === '') return null;
    folders.push(args[index + 1]);
  }
  return folders;
}

function readInput(stdin) {
  try {
    const input = JSON.parse(stdin);
    const { tool_name: tool, tool_input: toolInput } = input ?? {};
    if (typeof tool !== 'string' || toolInput === null || typeof toolInput !== 'object') return null;
    return { tool, toolInput, cwd: typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : null };
  } catch {
    return null;
  }
}

function judge(tool, target, scope, named) {
  try {
    if (Object.hasOwn(FILE_TOOLS, tool)) {
      if (!opensTo(scope.place, scope.cwd, target, scope.folders)) return denial(reason(fileTool(tool, shown(scope.place, scope.root, scope.cwd, target)), named));
    } else readCommand(target, scope);
  } catch (error) {
    return denial(error instanceof Refused ? reason(error.sentence, named) : COMMAND_UNREADABLE);
  }
  return '';
}

/**
 * The guard's stdout for one hook input: empty when the call passes, a denial otherwise.
 * `args` are its `--allow <folder>` pairs, `env` names CLAUDE_PROJECT_DIR, `platform` reads the paths.
 */
export function decide(stdin, { args = [], env = {}, platform = process.platform } = {}) {
  const allowed = allowedFolders(args);
  if (allowed === null) return denial(ARGUMENTS_UNREADABLE);
  const input = readInput(stdin);
  if (input === null) return denial(INPUT_UNREADABLE);
  const { tool, toolInput } = input;
  const key = Object.hasOwn(FILE_TOOLS, tool) ? FILE_TOOLS[tool] : Object.hasOwn(SHELL_TOOLS, tool) ? 'command' : null;
  if (key === null) return '';
  const target = toolInput[key];
  if (typeof target !== 'string' || target === '') return denial(INPUT_UNREADABLE);
  const place = placeOf(platform);
  const given = input.cwd === null ? null : hostForm(place, input.cwd);
  const root = rootOf(place, given, env.CLAUDE_PROJECT_DIR);
  if (root === null) return denial(INPUT_UNREADABLE);
  const cwd = given === null ? root : place.path.resolve(root, given);
  const folders = allowed.map((folder) => realFolder(place, place.path.resolve(root, folder))).filter((folder) => folder !== null);
  const named = allowed.map((folder) => `${folder.replace(/\\/g, '/').replace(/\/+$/, '')}/`);
  const scope = new Scope({ place, root, folders, cwd, dialect: SHELL_TOOLS[tool], cdpath: Boolean(env.CDPATH), read: readCommand, judge: judgeCommand });
  return judge(tool, target, scope, named);
}
