// The process tree a process started, and the end of processes checked by id and creation time.

import { execFileSync, spawnSync } from 'node:child_process';

const PROCESSES = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine,@{n='Created';e={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json -Compress";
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

export const sameProcess = (a, b) => a.pid === b.pid && Boolean(a.created) && a.created === b.created;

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
