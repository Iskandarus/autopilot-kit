// The test files a check's last red run failed, kept beside lessons.json until they pass alone; reading and writing never throw, and two writers ending together may lose one update, which the advisory list accepts.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const NODE_FAILED = /^\s*not ok \d+ - (\S+\.test\.mjs)\s*$/gm;
const DART_FAILED = /(\S+_test\.dart)\S*:.*\[E\]/g;
const TEST_FILE = /^[^*?[{]*(\.test\.mjs|_test\.dart)$/;

const normal = (file) => file.replaceAll('\\', '/').replace(/^\.\//, '');

export const isTestFile = (word) => TEST_FILE.test(word);

/** The distinct test files a run's output reports as failed, in node:test and flutter formats. */
export function failedFilesOf(text) {
  const files = [...text.matchAll(NODE_FAILED), ...text.matchAll(DART_FAILED)].map((match) => normal(match[1]));
  return [...new Set(files)];
}

const same = (a, b) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`);

/** The red files kept in `file`, a map from a check's name to its files. */
export function openRed(file) {
  const read = () => {
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
      return Object.fromEntries(Object.entries(data).filter(([, files]) => Array.isArray(files)).map(([name, files]) => [name, files.filter((red) => typeof red === 'string')]));
    } catch {
      return {};
    }
  };
  const save = (data) => {
    try {
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`);
        renameSync(temp, file);
      } finally {
        rmSync(temp, { force: true });
      }
    } catch {}
  };
  return {
    file,
    of: (check) => {
      const data = read();
      return Object.hasOwn(data, check.name) ? data[check.name] : [];
    },
    set(check, files) {
      const data = read();
      if (files.length > 0) data[check.name] = files;
      else delete data[check.name];
      save(data);
    },
    passedAlone(passed) {
      const data = read();
      for (const [name, files] of Object.entries(data)) {
        const left = files.filter((red) => !passed.some((file) => same(red, normal(file))));
        if (left.length > 0) data[name] = left;
        else delete data[name];
      }
      save(data);
    },
  };
}
