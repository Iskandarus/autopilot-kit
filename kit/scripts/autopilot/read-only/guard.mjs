// The PreToolUse hook of a read-only skill: reads the hook input on stdin and prints a denial for any write outside the folders `--allow` opens.
//   node scripts/autopilot/read-only/guard.mjs [--allow <folder>]...

import { readFileSync } from 'node:fs';
import { decide } from './judge.mjs';
import { COMMAND_UNREADABLE } from './reasons.mjs';

let stdin = '';
try {
  stdin = readFileSync(0, 'utf8');
} catch {}

let answer;
try {
  answer = decide(stdin, { args: process.argv.slice(2), env: process.env });
} catch {
  answer = `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: COMMAND_UNREADABLE } })}\n`;
}
process.stdout.write(answer);
