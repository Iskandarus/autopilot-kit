// A stand-in for claude -p that the test drives: it copies what the test appends to FAKE_DRIVE_FILE to its stdout, lines marked "err:" to its stderr, and exits on "exit".

import { existsSync, readFileSync } from 'node:fs';

const file = process.env.FAKE_DRIVE_FILE;
let read = 0;
process.stdin.resume();
setInterval(() => {
  if (!existsSync(file)) return;
  const lines = readFileSync(file, 'utf8').split('\n');
  const fresh = lines.slice(read, -1);
  read = lines.length - 1;
  for (const line of fresh) {
    if (line === 'exit') process.exit(0);
    if (line.startsWith('err:')) process.stderr.write(`${line.slice(4)}\n`);
    else process.stdout.write(`${line}\n`);
  }
}, 10);
