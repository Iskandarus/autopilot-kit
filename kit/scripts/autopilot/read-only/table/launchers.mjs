// The launchers of another shell: powershell and pwsh with their parameters read by prefix, cmd with its /c, /k and /r, and wsl.

import { splitArgs } from '../options.mjs';
import { Unreadable } from '../reasons.mjs';
import { literal } from '../scope.mjs';

export const FED = 'reads its program from a pipe or a heredoc';

/** The parameters of powershell.exe and pwsh: the full name, the shortest prefix that names it, and what follows it. */
const PARAMETERS = [
  ['help', 'h', 'switch'], ['?', '?', 'switch'], ['login', 'l', 'switch'], ['nologo', 'nol', 'switch'], ['noexit', 'noe', 'switch'],
  ['noprofile', 'nop', 'switch'], ['noprofileloadtime', 'noprofileloadtime', 'switch'], ['noninteractive', 'noni', 'switch'], ['interactive', 'i', 'switch'],
  ['sta', 'sta', 'switch'], ['mta', 'mta', 'switch'], ['servermode', 's', 'switch'], ['namedpipeservermode', 'nam', 'switch'],
  ['sshservermode', 'sshs', 'switch'], ['socketservermode', 'so', 'switch'], ['removeworkingdirectorytrailingcharacter', 'removeworkingdirectorytrailingcharacter', 'switch'],
  ['settingsfile', 'settings', 'value'], ['version', 'v', 'value'], ['psconsolefile', 'psc', 'value'], ['inputformat', 'in', 'value'], ['if', 'if', 'value'],
  ['outputformat', 'o', 'value'], ['of', 'of', 'value'], ['windowstyle', 'w', 'value'], ['executionpolicy', 'ex', 'value'], ['ep', 'ep', 'value'],
  ['configurationname', 'config', 'value'], ['configurationfile', 'configurationfile', 'value'], ['custompipename', 'cus', 'value'],
  ['encodedarguments', 'encodeda', 'value'], ['ea', 'ea', 'value'],
  ['workingdirectory', 'wo', 'folder'], ['wd', 'wd', 'folder'],
  ['encodedcommand', 'e', 'encoded'], ['ec', 'ec', 'encoded'],
  ['file', 'f', 'file'],
  ['command', 'c', 'command'], ['commandwithargs', 'commandwithargs', 'command'], ['cwa', 'cwa', 'command'],
];

/** What follows the parameter `name` names; unreadable when it names none, or parameters of different kinds. */
function kindOf(name) {
  const kinds = new Set(PARAMETERS.filter(([full, shortest]) => name.length >= shortest.length && full.startsWith(name)).map(([, , kind]) => kind));
  if (kinds.size !== 1) throw new Unreadable();
  return [...kinds][0];
}

function powershell(args, scope, label) {
  const pwsh = label.toLowerCase() === 'pwsh';
  let folder = null;
  let command = false;
  let index = 0;
  for (; index < args.length && /^[-/]/.test(args[index].text); index += 1) {
    const [, name, attached] = /^[-/]+([^:]*)(?::(.*))?$/s.exec(args[index].text);
    if (name === '') break;
    const kind = kindOf(name.toLowerCase());
    if (kind === 'encoded') scope.refuse(`${label} -EncodedCommand`, 'hides its command');
    if (kind === 'command') {
      [index, command] = [index + 1, true];
      break;
    }
    if (kind === 'switch') continue;
    const value = attached === undefined ? args[++index] : literal(attached);
    if (kind === 'file') {
      if ((!value || value.text === '-') && scope.fed) scope.refuse(label, FED);
      return;
    }
    if (kind === 'folder' && value) folder = value;
  }
  const rest = args.slice(index);
  if (rest.length === 0 || (rest.length === 1 && rest[0].text === '-')) {
    if (scope.fed) scope.refuse(label, FED);
    return;
  }
  if (pwsh && !command) return;
  if (rest.some((word) => word.dynamic)) throw new Unreadable();
  const inner = folder ? scope.with({ cwd: scope.folder(folder) }) : scope;
  inner.read(rest.map((word) => word.text).join(' '), inner.with({ dialect: 'powershell' }));
}

const CMD_RUNS = /^\/\/?[ckr]/i;

function cmd(args, scope, label) {
  const at = args.findIndex((word) => CMD_RUNS.test(word.text));
  if (at < 0) {
    if (scope.fed) scope.refuse(label, FED);
    return;
  }
  const length = CMD_RUNS.exec(args[at].text)[0].length;
  const rest = [{ ...args[at], text: args[at].text.slice(length) }, ...args.slice(at + 1)].filter((word) => word.text !== '');
  if (rest.some((word) => word.dynamic)) throw new Unreadable();
  scope.read(rest.map((word) => word.text).join(' '), scope.with({ dialect: 'cmd' }));
}

const WSL_READS = ['l', 'list', 'status', 'version', 'v', 'help', 'verbose', 'quiet', 'q', 'running', 'all', 'online', 'o'];
const WSL_RUNS = ['d', 'distribution', 'u', 'user', 'cd', 'shell-type', 'e', 'exec', 'system'];

function wsl(args, scope, label) {
  const parsed = splitArgs(args, { short: 'du', long: ['distribution', 'user', 'cd', 'shell-type'], leading: true });
  const other = parsed.options.find((option) => !WSL_READS.includes(option.name) && !WSL_RUNS.includes(option.name));
  if (other) scope.refuse(`${label} ${other.word.text}`, 'changes the WSL setup');
  const folder = parsed.values('cd')[0];
  const inner = folder ? scope.with({ cwd: scope.folder(folder) }) : scope;
  const { operands } = parsed;
  if (operands.length === 0) {
    if (scope.fed && !parsed.options.some((option) => WSL_READS.includes(option.name))) scope.refuse(label, FED);
    return;
  }
  if (parsed.has('e', 'exec')) return inner.judge(operands, inner.with({ dialect: 'bash' }));
  if (operands.some((word) => word.dynamic)) throw new Unreadable();
  inner.read(operands.map((word) => word.text).join(' '), inner.with({ dialect: 'bash' }));
}

export const LAUNCHERS = { powershell, pwsh: powershell, cmd, wsl };
