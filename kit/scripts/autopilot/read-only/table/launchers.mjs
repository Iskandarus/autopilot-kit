// The launchers of another shell: Windows PowerShell and pwsh, each with its own reading of its parameters, cmd with its /c, /k and /r, and wsl.

import { splitArgs } from '../options.mjs';
import { Unreadable } from '../reasons.mjs';
import { literal } from '../scope.mjs';

export const FED = 'reads its program from a pipe or a heredoc';

const DASH = /^[-/\u2013\u2014\u2015]/;

/** The parameters of pwsh: the full name, the shortest prefix that names it, and what follows it. */
const PWSH = [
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

/** The parameters of Windows PowerShell 5.1 as its own reader takes them; -WorkingDirectory there does not move the folder. */
const WINDOWS = [
  ['help', 'h', 'switch'], ['?', '?', 'switch'], ['nologo', 'nol', 'switch'], ['noexit', 'noe', 'switch'], ['noprofile', 'nop', 'switch'],
  ['noninteractive', 'noni', 'switch'], ['sta', 's', 'switch'], ['mta', 'mta', 'switch'], ['servermode', 's', 'switch'],
  ['namedpipeservermode', 'nam', 'switch'], ['socketservermode', 'so', 'switch'], ['importsystemmodules', 'imp', 'switch'],
  ['inputformat', 'i', 'value'], ['if', 'if', 'value'], ['outputformat', 'o', 'value'], ['of', 'of', 'value'], ['windowstyle', 'w', 'value'],
  ['executionpolicy', 'ex', 'value'], ['ep', 'ep', 'value'], ['configurationname', 'config', 'value'], ['encodedarguments', 'encodeda', 'value'], ['ea', 'ea', 'value'],
  ['workingdirectory', 'wo', 'value'], ['wd', 'wd', 'value'],
  ['encodedcommand', 'e', 'encoded'], ['ec', 'ec', 'encoded'],
  ['file', 'f', 'file'],
  ['command', 'c', 'command'],
];

/** What follows the parameter `name` of `table`: null when it names none, unreadable when it names parameters of different kinds. */
function kindOf(table, name) {
  const kinds = new Set(table.filter(([full, shortest]) => name.length >= shortest.length && full.startsWith(name)).map(([, , kind]) => kind));
  if (kinds.size > 1) throw new Unreadable();
  return kinds.size === 1 ? [...kinds][0] : null;
}

/** Reads the parameters before the command: pwsh takes `-name:value` and refuses an unknown name, Windows PowerShell runs from it. */
function readParameters(args, scope, label, windows) {
  let folder = null;
  let index = 0;
  for (; index < args.length && DASH.test(args[index].text); index += 1) {
    if (args[index].dynamic) throw new Unreadable();
    const [, name, attached] = windows ? [null, args[index].text.slice(1)] : /^[-/\u2013\u2014\u2015]+([^:]*)(?::(.*))?$/s.exec(args[index].text);
    if (name === '') break;
    const kind = kindOf(windows ? WINDOWS : PWSH, name.toLowerCase());
    if (kind === null && windows) return { rest: args.slice(index), folder, script: false };
    if (kind === null) throw new Unreadable();
    if (kind === 'encoded') scope.refuse(`${label} -EncodedCommand`, 'hides its command');
    if (kind === 'command') return { rest: args.slice(index + 1), folder, script: false };
    if (kind === 'switch') continue;
    const value = attached === undefined ? args[++index] : literal(attached);
    if (kind === 'file') return { file: value ?? null };
    if (kind === 'folder' && value) folder = value;
  }
  if (!windows && args[index]?.dynamic) throw new Unreadable();
  return { rest: args.slice(index), folder, script: !windows };
}

function launch(reading, scope, label) {
  if (reading.file !== undefined) {
    if ((!reading.file || reading.file.text === '-') && scope.fed) scope.refuse(label, FED);
    return;
  }
  const { rest, folder, script } = reading;
  if (rest.length === 0 || (rest.length === 1 && rest[0].text === '-')) {
    if (scope.fed) scope.refuse(label, FED);
    return;
  }
  if (script) return;
  if (rest.some((word) => word.dynamic)) throw new Unreadable();
  const inner = folder ? scope.with({ cwd: scope.folder(folder) }) : scope;
  inner.read(rest.map((word) => word.text).join(' '), inner.with({ dialect: 'powershell' }));
}

const pwsh = (args, scope, label) => launch(readParameters(args, scope, label, false), scope, label);

/** A word the launcher of Windows PowerShell reads with its value when it comes first: -Version or -PSConsoleFile by any prefix. */
const nativeFirst = (word) => /^-./.test(word?.text ?? '') && ['version', 'psconsolefile'].some((full) => full.startsWith(word.text.slice(1).toLowerCase()));

/** Judges powershell as Windows PowerShell reads it, with and without its launcher's first parameter, and as pwsh, which may run by that name. */
function powershell(args, scope, label) {
  launch(readParameters(args, scope, label, true), scope, label);
  if (nativeFirst(args[0])) launch(readParameters(args.slice(2), scope, label, true), scope, label);
  pwsh(args, scope, label);
}

/** The words cmd runs: what follows the first /c, /k or /r in its switches, each /-joined word split as cmd splits it; null when it runs none. */
function cmdRuns(args) {
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at];
    if (word.dynamic) throw new Unreadable();
    const text = word.text.startsWith('//') ? word.text.slice(1) : word.text;
    for (let slash = text.indexOf('/'); slash >= 0; slash = text.indexOf('/', slash + 2)) {
      const letter = text[slash + 1];
      if (letter === undefined || letter === '/') throw new Unreadable();
      if (/[ckr]/i.test(letter)) return [{ ...word, text: text.slice(slash + 2) }, ...args.slice(at + 1)].filter((part) => part.text !== '');
    }
  }
  return null;
}

function cmd(args, scope, label) {
  const rest = cmdRuns(args);
  if (rest === null || rest.length === 0) {
    if (scope.fed) scope.refuse(label, FED);
    return;
  }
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

export const LAUNCHERS = { powershell, pwsh, cmd, wsl };
