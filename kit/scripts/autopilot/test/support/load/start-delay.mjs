// A preload for NODE_OPTIONS=--import: a node process blocks for AUTOPILOT_START_DELAY_MS (4000 by default) before it runs, as on a machine under load.
// AUTOPILOT_START_DELAY_SKIP is a pattern for the command lines that start at once. It sits outside the suite and is used by hand:
// NODE_OPTIONS="--import <this file as a file URL>" node --test <file>

const delayMs = Number(process.env.AUTOPILOT_START_DELAY_MS ?? 4000);
const skip = process.env.AUTOPILOT_START_DELAY_SKIP ? new RegExp(process.env.AUTOPILOT_START_DELAY_SKIP) : null;
const commandLine = [...process.execArgv, ...process.argv.slice(1)].join(' ');

if (!skip?.test(commandLine)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
