// The relay test files under a loaded machine: one busy process per core, then the files three times, each run to exit 0 with 0 failed tests.
// Needs only the CPU, with nothing beside it: run it in a place of the machine's queue taken with --alone; it starts no claude and reaches no service. Run by name:
//   node scripts/autopilot/live/relay-under-load.mjs [runs]
// The loader is stopped at the end, also after a failure. The exit code is 0 only when every run passed.

import { spawn } from 'node:child_process';
import { coreCount, failedTests, testArguments, withLoad } from './load/loader.mjs';

const RUNS = Number(process.argv[2] ?? 3);

const runTests = () => new Promise((resolve) => {
  const started = Date.now();
  let output = '';
  const child = spawn(process.execPath, testArguments(), { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  child.on('close', (code) => resolve({ code, failed: failedTests(output), seconds: Math.round((Date.now() - started) / 1000), output }));
});

const results = await withLoad(async () => {
  const runs = [];
  for (let run = 1; run <= RUNS; run += 1) {
    const result = await runTests();
    console.log(`run ${run}: exit ${result.code}, ${result.failed} failed tests, ${result.seconds} s`);
    if (result.code !== 0) console.log(result.output);
    runs.push(result);
  }
  return runs;
});

console.log(`load: ${coreCount()} busy processes, one per core`);
process.exitCode = results.every((result) => result.code === 0 && result.failed === 0) ? 0 : 1;
