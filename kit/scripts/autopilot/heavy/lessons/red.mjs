// The test files a check's last red run failed, kept beside lessons.json until they pass alone; reading and writing never throw.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const NODE_FAILED = /^\s*not ok \d+ - (\S+\.test\.mjs)\s*$/gm;
const DART_FAILED = /(\S+_test\.dart)\S*:.*\[E\]/g;
const TEST_FILE = /\.test\.mjs$|_test\.dart$/;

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
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  };
  const save = (data) => {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    } catch {}
  };
  return {
    file,
    of: (check) => (Array.isArray(read()[check.name]) ? read()[check.name] : []),
    set(check, files) {
      const data = read();
      if (files.length > 0) data[check.name] = files;
      else delete data[check.name];
      save(data);
    },
    passedAlone(passed) {
      const data = read();
      for (const [name, files] of Object.entries(data)) {
        const left = Array.isArray(files) ? files.filter((red) => !passed.some((file) => same(red, normal(file)))) : [];
        if (left.length > 0) data[name] = left;
        else delete data[name];
      }
      save(data);
    },
  };
}
