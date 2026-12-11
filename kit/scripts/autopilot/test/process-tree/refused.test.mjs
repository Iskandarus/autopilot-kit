import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { launch } from '../../resources/launch.mjs';
import { run, runAsync } from '../../shell.mjs';

const REFUSED = ['%PATH%', 'a%b%c', 'line1\nline2', 'nul\0here'];
const onlyWindows = process.platform !== 'win32' && 'run, runAsync and the supervisor plan for the real platform, and only Windows refuses through cmd';

function markingShim(name) {
  const folder = join(TEMP, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'mark.cmd'), '@type nul > "%~dp0marker.txt"\r\n');
  return { folder, shim: join(folder, 'mark.cmd'), marker: join(folder, 'marker.txt') };
}

function assertRefused(result, argument, how) {
  assert.equal(result.ok, false, how);
  const reason = result.stderr.trimEnd();
  assert.ok(reason.includes(JSON.stringify(argument)), `${how}: ${reason}`);
  assert.equal(reason.includes('\n'), false, `${how}: ${reason}`);
}

test('TC-spawn-without-shell-03 a refused argument starts nothing through run, runAsync and the supervisor', { skip: onlyWindows }, async () => {
  const { shim, marker } = markingShim('refused run');
  for (const argument of REFUSED) {
    assertRefused(run(shim, ['api', argument]), argument, 'run');
    assertRefused(await runAsync(shim, ['api', argument]), argument, 'runAsync');
    assertRefused(run(shim, ['api', argument], { endTree: true }), argument, 'run with endTree');
    assertRefused(await runAsync(shim, ['api', argument], { endTree: true }), argument, 'runAsync with endTree');
    assert.equal(existsSync(marker), false, JSON.stringify(argument));
  }

  assert.equal(run(shim, ['api', 'a%20b']).ok, true);
  assert.equal(existsSync(marker), true);
});

test('TC-spawn-without-shell-03 a refused argument makes launch throw its one-line reason and start nothing', () => {
  const { folder, marker } = markingShim('refused launch');
  for (const argument of REFUSED) {
    assert.throws(
      () => launch('mark', ['api', argument], { cwd: folder, env: { Path: folder }, stdio: 'ignore', platform: 'win32' }),
      (error) => error.message.includes(JSON.stringify(argument)) && !error.message.includes('\n'),
      JSON.stringify(argument),
    );
    assert.equal(existsSync(marker), false, JSON.stringify(argument));
  }
});
