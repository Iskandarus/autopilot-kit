#!/usr/bin/env node
// A stand-in relay for the live orphan check: closes the sessions recorded in its folder, opens one session in the main folder through the relay's window module, prints what it did and waits.
//   node scripts/autopilot/live/window/stand-in.mjs <records folder> <session id> <prompt>

import { dirname } from 'node:path';
import { windowName } from '../../relay/session/interactive.mjs';
import { SETTINGS } from '../../relay/session/run.mjs';
import { hostedWindows } from '../../relay/window/hosted.mjs';
import { claudeArgs, windowEnv } from '../../relay/window/launch.mjs';
import { closeLeftOvers } from '../../relay/window/records.mjs';
import { git } from '../../shell.mjs';

const [folder, id, prompt] = process.argv.slice(2);
const main = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], import.meta.dirname));
const leftOvers = [];
closeLeftOvers({ folder, log: (entry) => leftOvers.push(entry) });
const name = windowName({ number: 1, kind: 'orphan', id });
const window = hostedWindows({ folder }).open({ title: name, command: 'claude', args: claudeArgs({ name, id, prompt, settings: SETTINGS }), cwd: main, env: windowEnv(process.env), id });
process.stdout.write(`${JSON.stringify({ pid: process.pid, name, host: window.root, leftOvers })}\n`);
setInterval(() => {}, 60 * 1000);
