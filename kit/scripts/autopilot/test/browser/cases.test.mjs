import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../config/active.mjs';
import { deviceNeed, readCases } from '../../parallel/cases.mjs';
import { browserConfig, caseOf, casesBody, useBrowserConfig } from './support.mjs';


afterEach(() => {
  useConfig(null);
});

const need = (levels, paths = []) => deviceNeed(levels.map((level) => caseOf(level)), paths);

test('TC-kit-browser-tester-03 a device-browser case needs the Browser, read in any case from a table', () => {
  useBrowserConfig();

  assert.equal(need(['device-browser']), 'Browser');
  assert.deepEqual(readCases(casesBody('Device-Browser')).cases.map(({ level }) => level), ['device-browser']);
  assert.equal(deviceNeed(readCases(casesBody('Device-Browser')).cases, []), 'Browser');
});

test('TC-kit-browser-tester-03 a struck device-browser row gives the fallback, and unit cases with no desktopPaths give none', () => {
  useBrowserConfig();
  const struck = [caseOf('device-browser', true), caseOf('unit')];

  assert.equal(deviceNeed(struck, ['docs/a.md']), null);
  assert.equal(need(['unit'], ['src/a.ts']), null);
});

test('TC-kit-browser-tester-03 the Windows and Android levels still give Desktop, Mobile and Both', () => {
  useBrowserConfig({ ...browserConfig(), testCases: { folders: ['api/tests/'], desktopPaths: ['app/'] } });

  assert.equal(need(['device-windows']), 'Desktop');
  assert.equal(need(['device-android']), 'Mobile');
  assert.equal(need(['device-windows', 'device-android']), 'Both');
  assert.equal(need(['unit'], ['app/a.dart']), 'Desktop');
});
