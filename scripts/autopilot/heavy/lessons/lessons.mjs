// node scripts/autopilot/heavy/lessons/lessons.mjs [--counts] [--json]: the lessons of this repository's runs.

import { pathToFileURL } from 'node:url';
import { countsByKind, lessonLine } from './render.mjs';
import { UnreadableLessons, lessonsFile, readLessons } from './store.mjs';

const USAGE = 'usage: lessons.mjs [--counts] [--json]';
const OPTIONS = new Set(['--counts', '--json']);

/** Prints the lessons and answers the exit code; `deps` swaps the file, the folder and the output in tests. */
export function main(argv, deps = {}) {
  const out = deps.out ?? ((text) => process.stdout.write(`${text}\n`));
  const err = deps.err ?? ((text) => process.stderr.write(`${text}\n`));
  if (argv.some((word) => !OPTIONS.has(word))) {
    err(USAGE);
    return 2;
  }
  try {
    const lessons = readLessons(deps.file ?? lessonsFile(deps.cwd ?? process.cwd()));
    const counts = countsByKind(lessons);
    if (argv.includes('--json')) out(JSON.stringify(argv.includes('--counts') ? counts : lessons, null, 2));
    else if (lessons.length === 0) out('No lesson recorded.');
    else if (argv.includes('--counts')) for (const [kind, count] of Object.entries(counts)) out(`${kind} ${count}`);
    else for (const lesson of lessons) out(lessonLine(lesson));
    return 0;
  } catch (error) {
    err(error instanceof UnreadableLessons ? error.message : `lessons: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
