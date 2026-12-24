// Preloaded by every process of a tree under test: it holds a file while it lives, records the processes it starts and answers the process list of Windows from those records.

import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { FOLDER, holdLiveFile, REFUSED, recordStart, standInRows } from './stand-in-list.mjs';

const folder = process.env[FOLDER];
const { execFileSync, spawn } = childProcess;

holdLiveFile(folder);

childProcess.spawn = (...rest) => {
  const created = new Date().toISOString();
  const child = spawn(...rest);
  if (child.pid) recordStart(folder, { pid: child.pid, ppid: process.pid, created });
  return child;
};

const asListed = ({ pid, ppid, name, commandLine, created }) => ({ ProcessId: pid, ParentProcessId: ppid, Name: name, CommandLine: commandLine, Created: created });

childProcess.execFileSync = (command, ...rest) => {
  if (command !== 'powershell') return execFileSync(command, ...rest);
  return Buffer.from(JSON.stringify(standInRows(folder, { refused: Boolean(process.env[REFUSED]) }).map(asListed)));
};

syncBuiltinESMExports();
