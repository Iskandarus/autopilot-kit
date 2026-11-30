// A preload that fails the first make or kit-test removal of a folder once, as AUTOPILOT_FAIL_FIRST names (mkdtemp:EPERM or rm:EBUSY).

import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';

const [operation, code] = (process.env.AUTOPILOT_FAIL_FIRST ?? '').split(':');
const NAMES = { mkdtemp: 'mkdtempSync', rm: 'rmSync' };
const name = NAMES[operation];

if (name && code && String(process.argv[1]).endsWith('.test.mjs')) {
  const original = fs[name];
  let failed = false;
  fs[name] = (...args) => {
    const own = operation === 'mkdtemp' || basename(String(args[0])).startsWith('kit-test-');
    if (own && !failed) {
      failed = true;
      throw Object.assign(new Error(`${code}: ${operation} failed once by the preload`), { code });
    }
    return original(...args);
  };
  syncBuiltinESMExports();
}
