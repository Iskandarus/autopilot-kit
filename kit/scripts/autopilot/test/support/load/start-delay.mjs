// A preload that blocks a node process for AUTOPILOT_START_DELAY_MS before it runs, except command lines matching AUTOPILOT_START_DELAY_SKIP.

const delayMs = Number(process.env.AUTOPILOT_START_DELAY_MS ?? 4000);
const skip = process.env.AUTOPILOT_START_DELAY_SKIP ? new RegExp(process.env.AUTOPILOT_START_DELAY_SKIP) : null;
const commandLine = [...process.execArgv, ...process.argv.slice(1)].join(' ');

if (!skip?.test(commandLine)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
