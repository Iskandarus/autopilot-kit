import { fakeChild, stores } from './support.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../../../resources/resources.mjs';
import { catalogueConfig } from '../catalogue/support.mjs';

/** `resources` run on a fake child, a fake clock and temp stores; `deps` adds to or replaces the dependencies. */
export function cli(argv, overrides = {}) {
  const fake = fakeChild(overrides);
  const parts = stores();
  const err = [];
  const run = () => main(argv, {
    dir: join(parts.folder, 'queue'),
    watch: null,
    now: parts.clock.now,
    sleep: parts.clock.sleep,
    alive: () => true,
    launch: fake.launch,
    endTree: fake.endTree,
    lower: () => {},
    config: catalogueConfig(),
    mainRoot: 'D:/repo',
    cwd: '/elsewhere/task',
    history: parts.history,
    lessons: parts.lessons,
    out: () => {},
    err: (text) => err.push(text),
    ...overrides.deps,
  });
  return { ...fake, ...parts, run, err, dir: join(parts.folder, 'queue') };
}

export const historyOnDisk = (parts) => (existsSync(join(parts.folder, 'history.json')) ? JSON.parse(readFileSync(join(parts.folder, 'history.json'), 'utf8')) : {});
