// A foreign writer: appends 400 lines to the file in the first argument, one by one with a short pause and with no lock, as the logon watcher does.

import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const [file] = process.argv.slice(2);
for (let index = 0; index < 400; index += 1) {
  appendFileSync(file, `${JSON.stringify({ at: new Date(Date.UTC(2026, 10, 30, 23, 50) + index * 3000).toISOString(), event: 'change', key: `foreign-${index}` })}\n`);
  if (index % 10 === 0) await sleep(1);
}
