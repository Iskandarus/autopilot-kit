// A run journal in the fake repository with a reader of the events the steps logged into it, and a lock of the state that another process takes while a step moves its card.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { replaceRunner } from '../../shell.mjs';
import { isCardWrite } from '../support/board/card-writes.mjs';

export function openJournal(github) {
  const runs = join(github.commonDir, 'autopilot');
  mkdirSync(runs, { recursive: true });
  writeFileSync(join(runs, 'run-2026-10-18-1100.md'), 'Status: running\n# Autopilot run 2026-10-18 11:00\n\n## Tasks in flight\n\n## Handoff\n');
  const events = join(runs, 'run-2026-10-18-1100.events.jsonl');
  return () => (existsSync(events) ? readFileSync(events, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
}

/** Lets another process take `lock` when the card moves, so the mark of the post is kept and only its clearing fails. */
export function lockAtMove(lock) {
  let held = false;
  const inner = replaceRunner((command, args, options) => {
    if (!held && command === 'gh' && isCardWrite(`gh ${args.join(' ')}`)) {
      held = true;
      lock.hold();
    }
    return inner(command, args, options);
  });
}
