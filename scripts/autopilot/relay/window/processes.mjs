// The process tree a relay or probe window started, the windows and pseudo consoles on screen, and the end of processes checked by id and creation time.

import { execFileSync, spawnSync } from 'node:child_process';

const PROCESSES = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,@{n='Created';e={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json -Compress";
const WINDOWS = "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object Id,ProcessName,MainWindowTitle,@{n='Handle';e={[int64]$_.MainWindowHandle}} | ConvertTo-Json -Compress";
const PSEUDO_CONSOLES = `Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class PseudoConsoles {
  public delegate bool Visit(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(Visit visit, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint relation);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
  public static List<long[]> All() {
    var rows = new List<long[]>();
    EnumWindows((window, data) => {
      var name = new StringBuilder(64);
      GetClassName(window, name, 64);
      if (name.ToString() != "PseudoConsoleWindow") return true;
      uint pid, ownerPid = 0;
      GetWindowThreadProcessId(window, out pid);
      var owner = GetWindow(window, 4);
      if (owner != IntPtr.Zero) GetWindowThreadProcessId(owner, out ownerPid);
      rows.Add(new long[] { window.ToInt64(), pid, owner.ToInt64(), ownerPid });
      return true;
    }, IntPtr.Zero);
    return rows;
  }
}
'@
[PseudoConsoles]::All() | ForEach-Object { [pscustomobject]@{ handle = $_[0]; pid = $_[1]; owner = $_[2]; ownerPid = $_[3] } } | ConvertTo-Json -Compress`;
const CLOCK_SLACK_MS = 1000;
const CONTROL = /[\u0000-\u001f]/g;

function powershell(command, { timeoutMs, exec = execFileSync } = {}) {
  const encoded = Buffer.from(command, 'utf16le').toString('base64');
  const limit = timeoutMs ? { timeout: timeoutMs } : {};
  const out = exec('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...limit }).toString().trim();
  if (!out) return [];
  const value = JSON.parse(out.replace(CONTROL, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`));
  return Array.isArray(value) ? value : [value];
}

export function snapshot({ timeoutMs, exec } = {}) {
  return powershell(PROCESSES, { timeoutMs, exec }).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, commandLine: p.CommandLine ?? '', created: p.Created }));
}

export const pseudoConsoles = () => powershell(PSEUDO_CONSOLES);

export const sameProcess = (a, b) => a.pid === b.pid && Boolean(a.created) && a.created === b.created;

export function createdOf(list, pid, since) {
  const found = list.find((p) => p.pid === pid);
  return found && Date.parse(found.created) >= since - CLOCK_SLACK_MS ? found.created : null;
}

export function treeOf(list, root) {
  const top = list.find((p) => sameProcess(p, root));
  if (!top) return [];
  const tree = [top];
  const ids = new Set([top.pid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of list) {
      const parent = tree.find((t) => t.pid === p.ppid);
      if (!ids.has(p.pid) && parent && p.created >= parent.created) {
        ids.add(p.pid);
        tree.push(p);
        grew = true;
      }
    }
  }
  return tree;
}

const unquoted = (word) => word?.replace(/^"(.*)"$/, '$1');

const startedWith = (commandLine, id) => commandLine.split(/\s+/).some((word, index, words) => word === '--session-id' && unquoted(words[index + 1]) === id);

export const bySession = (list, id) => list.filter((p) => /^claude(\.exe)?$/i.test(p.name) && startedWith(p.commandLine, id));

export function bornAfter(list, baseline, since, name) {
  const before = new Set(baseline.map((p) => p.pid));
  return list.filter((p) => !before.has(p.pid) && p.name.toLowerCase() === name.toLowerCase() && Date.parse(p.created) >= since);
}

export function hostOf(consoles, tree, terminals) {
  const ours = new Set(tree.map((p) => p.pid));
  const owned = consoles.filter((c) => ours.has(c.pid));
  const host = terminals.find((t) => owned.some((c) => c.ownerPid === t.pid));
  if (!host) {
    const reason = terminals.length === 0 ? 'no Windows Terminal was born after the launch' : 'no Windows Terminal born after the launch owns a pseudo console of the session';
    return { terminal: null, reason, consoles: owned };
  }
  const foreign = consoles.filter((c) => c.ownerPid === host.pid && !ours.has(c.pid)).map((c) => c.pid);
  if (foreign.length > 0) return { terminal: null, reason: `Windows Terminal ${host.pid} also hosts the consoles of ${foreign.join(', ')}`, consoles: owned };
  const pids = owned.filter((c) => c.ownerPid === host.pid).map((c) => c.pid);
  return { terminal: host, reason: `Windows Terminal ${host.pid} owns the pseudo console windows of ${pids.join(', ')} and no other`, consoles: owned };
}

export function windowsOf(processes, title) {
  const ours = new Set(processes.map((p) => p.pid));
  return powershell(WINDOWS)
    .filter((w) => ours.has(w.Id) || String(w.MainWindowTitle).includes(title))
    .map((w) => ({ pid: w.Id, process: w.ProcessName, title: w.MainWindowTitle, handle: w.Handle }));
}

export const brief = (list) => list.map(({ pid, ppid, name, created }) => ({ pid, ppid, name, created }));

function taskkill(pids) {
  return spawnSync('taskkill', ['/F', ...pids.flatMap((pid) => ['/pid', String(pid)])], { windowsHide: true }).status;
}

function whySkipped(list, target) {
  if (!target.created) return 'its creation time was never recorded';
  const holder = list.find((p) => p.pid === target.pid);
  return holder ? `pid ${target.pid} now belongs to ${holder.name} created ${holder.created}` : 'gone';
}

export function endProcesses(targets, { tree = true, take = snapshot, kill = taskkill } = {}) {
  const list = take();
  const chosen = new Map();
  const skipped = [];
  for (const target of targets) {
    const found = list.find((p) => sameProcess(p, target));
    if (!found) skipped.push({ pid: target.pid, created: target.created ?? null, reason: whySkipped(list, target) });
    else for (const p of tree ? treeOf(list, found) : [found]) chosen.set(`${p.pid}@${p.created}`, p);
  }
  const ended = brief([...chosen.values()]);
  const at = Date.now();
  const code = ended.length > 0 ? kill(ended.map((p) => p.pid)) : null;
  return { tree, at, ms: Date.now() - at, code, ended, skipped };
}
