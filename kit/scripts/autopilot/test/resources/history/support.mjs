// The fixture of the history cases: a store on a temp folder and on a clock the test sets, and the files of the history as bytes.

import { TEMP } from '../../support/temp.mjs';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openStore } from '../../../resources/store.mjs';

export const line = (at, name = at, extra = {}) => ({ at, event: 'probe', key: name, ...extra });
export const text = (...lines) => lines.map((row) => `${JSON.stringify(row)}\n`).join('');

/** A store on a fresh folder whose clock stands at `at` until `set(at)`; `month(name)` and `single()` read the files, `write` and `append` fill them. */
export function world(at) {
  const dir = mkdtempSync(join(TEMP, 'history-'));
  const folder = join(dir, 'resources-history');
  const singleFile = join(dir, 'resources-history.jsonl');
  let time = Date.parse(at);
  const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
  return {
    dir,
    folder,
    singleFile,
    splitFile: join(folder, '.split.json'),
    now: () => time,
    set: (next) => { time = Date.parse(next); },
    store: openStore(dir, { now: () => time }),
    files: () => readdirSync(folder).sort(),
    month: (name) => read(join(folder, `${name}.jsonl`)),
    single: () => read(singleFile),
    write(name, content) {
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, name), content);
    },
    append: (content) => appendFileSync(singleFile, content),
  };
}

/** Fills the files of `months` and answers their bytes by name. */
export function fillMonths(place, months) {
  const filled = Object.fromEntries(months.map((month) => [month, text(line(`${month}-03T04:05:06.000Z`), line(`${month}-20T04:05:06.000Z`))]));
  for (const [month, content] of Object.entries(filled)) place.write(`${month}.jsonl`, content);
  return filled;
}

export const monthsOnDisk = (place, months) => Object.fromEntries(months.map((month) => [month, place.month(month)]));
