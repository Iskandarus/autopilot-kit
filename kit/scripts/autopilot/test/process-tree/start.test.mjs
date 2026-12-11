import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { startPlan } from '../../process-tree/start.mjs';

const SET_A = [['-c', 'a && b'], ['x?q=a%20b&per_page=100'], ['rev-parse', 'HEAD^{tree}'], ['say "hi"', '']];
const CMD = process.env.ComSpec || 'cmd.exe';
const escapedPath = (path) => path.replace(/[()\][%!^"`<>&|;, *?]/g, '^$&');

function inFolder(body) {
  const folder = mkdtempSync(join(TEMP, 'start-'));
  try {
    writeFileSync(join(folder, 'tool.exe'), '');
    writeFileSync(join(folder, 'shim.cmd'), '');
    body(folder, { Path: folder });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const cmdLineOf = (plan) => {
  assert.equal(plan.file, CMD);
  assert.equal(plan.args.length, 4);
  assert.deepEqual(plan.args.slice(0, 3), ['/d', '/s', '/c']);
  assert.deepEqual(plan.options, { windowsVerbatimArguments: true });
  assert.equal('shell' in plan.options, false);
  assert.match(plan.args[3], /^".*"$/s);
  return plan.args[3].slice(1, -1);
};

test('TC-spawn-without-shell-01 an exe found on Windows starts directly with its arguments and no shell, and off Windows the command starts as given', () => {
  inFolder((folder, env) => {
    for (const args of SET_A) {
      const plan = startPlan('tool', args, { env, cwd: TEMP, platform: 'win32' });
      assert.equal(plan.file, join(folder, 'tool.exe'));
      assert.deepEqual(plan.args, args);
      assert.notEqual(plan.args, args);
      assert.equal('shell' in plan.options, false);
      assert.equal('windowsVerbatimArguments' in plan.options, false);

      const elsewhere = startPlan('tool', args, { env, cwd: TEMP, platform: 'linux' });
      assert.deepEqual(elsewhere, { file: 'tool', args, options: {} });
    }
  });
});

test('TC-spawn-without-shell-02 a shim goes through one explicit cmd line with every argument quoted and caret-escaped', () => {
  inFolder((folder, env) => {
    const shim = escapedPath(join(folder, 'shim.cmd'));

    const api = cmdLineOf(startPlan('shim', ['api', 'x?q=a%20b&per_page=100'], { env, cwd: TEMP, platform: 'win32' }));
    assert.equal(api, `${shim} ^"api^" ^"x^?q=a^%20b^&per_page=100^"`);

    const tree = cmdLineOf(startPlan('shim.cmd', ['rev-parse', 'HEAD^{tree}'], { env, cwd: TEMP, platform: 'win32' }));
    assert.equal(tree, `${shim} ^"rev-parse^" ^"HEAD^^{tree}^"`);

    const quoted = cmdLineOf(startPlan('shim', ['say "hi"', '', 'tail\\'], { env, cwd: TEMP, platform: 'win32' }));
    assert.equal(quoted, `${shim} ^"say^ ^"^"hi^"^"^" ^"^" ^"tail\\\\^"`);

    const bin = join(folder, 'node_modules', '.bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'x.cmd'), '');
    const twice = cmdLineOf(startPlan(join(bin, 'x.cmd'), ['rev-parse', 'HEAD^{tree}', 'a&b'], { env, cwd: TEMP, platform: 'win32' }));
    assert.equal(twice, `${escapedPath(join(bin, 'x.cmd'))} ^^^"rev-parse^^^" ^^^"HEAD^^^^{tree}^^^" ^^^"a^^^&b^^^"`);

    const builtIn = cmdLineOf(startPlan('echo', ['a&b'], { env, cwd: TEMP, platform: 'win32' }));
    assert.equal(builtIn, 'echo ^"a^&b^"');

    for (const command of ['shim', 'shim.cmd', 'echo']) {
      assert.deepEqual(startPlan(command, ['a&b'], { env, cwd: TEMP, platform: 'linux' }), { file: command, args: ['a&b'], options: {} });
    }
  });
});

test('TC-spawn-without-shell-03 an argument cmd would expand or cut through a shim is refused with a one-line reason naming it', () => {
  inFolder((_folder, env) => {
    for (const argument of ['%PATH%', 'a%b%c', 'line1\nline2', 'nul\0here']) {
      const plan = startPlan('shim', ['api', argument], { env, cwd: TEMP, platform: 'win32' });
      assert.deepEqual(Object.keys(plan), ['refused'], JSON.stringify(argument));
      assert.equal(plan.refused.includes('\n'), false);
      assert.ok(plan.refused.includes(JSON.stringify(argument)), plan.refused);
      assert.equal(startPlan('tool', ['api', argument], { env, cwd: TEMP, platform: 'win32' }).refused, undefined);
    }

    const single = startPlan('shim', ['a%20b&x'], { env, cwd: TEMP, platform: 'win32' });
    assert.equal(single.refused, undefined);
    assert.ok(single.args[3].endsWith('^"a^%20b^&x^""'), single.args[3]);

    const split = startPlan('shim', ['a%b', 'c%d'], { env, cwd: TEMP, platform: 'win32' });
    assert.match(split.refused, /^the argument "c%d" closes a pair of % signs/);
  });
});
