// Preloaded by every process of a tree under test: it holds a file while it lives, records the processes it starts and answers the process list of Windows from those records.

import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { FOLDER, holdLiveFile, noteFate, REFUSED, recordStart, standInRows } from './stand-in-list.mjs';

const folder = process.env[FOLDER];
const { execFileSync, spawn, spawnSync } = childProcess;

holdLiveFile(folder);

childProcess.spawn = (...rest) => {
  const created = new Date().toISOString();
  const child = spawn(...rest);
  if (child.pid) recordStart(folder, { pid: child.pid, ppid: process.pid, created });
  return child;
};

childProcess.spawnSync = (command, args, ...rest) => {
  const result = spawnSync(command, args, ...rest);
  if (command === 'taskkill') for (const pid of new Set(String(result.stdout).match(/\d+/g))) noteFate(folder, pid, `named by ${command} ${args.join(' ')}`);
  return result;
};

const asListed = ({ pid, ppid, name, commandLine, created }) => ({ ProcessId: pid, ParentProcessId: ppid, Name: name, CommandLine: commandLine, Created: created });

childProcess.execFileSync = (command, ...rest) => {
  if (command !== 'powershell') return execFileSync(command, ...rest);
  return Buffer.from(JSON.stringify(standInRows(folder, { refused: Boolean(process.env[REFUSED]) }).map(asListed)));
};

syncBuiltinESMExports();
