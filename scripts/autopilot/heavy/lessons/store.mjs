// The lessons of a repository, in its git common dir so every worktree shares them; recording never throws.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from '../../shell.mjs';
import { applyTimeout } from './apply.mjs';
import { adviceOf, classify } from './classify.mjs';
import { renderMarkdown } from './render.mjs';
import { testRun } from './summary.mjs';

export class UnreadableLessons extends Error {}

function write(file, text) {
  const temp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, text);
    renameSync(temp, file);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {}
    throw error;
  }
}

/** The lessons in `file`: none when it is missing; an error when it does not parse. */
export function readLessons(file) {
  if (!existsSync(file)) return [];
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (Array.isArray(data)) return data;
  } catch {}
  throw new UnreadableLessons(`The lessons file ${file} does not parse`);
}

/** The lessons kept in `file`, with `lessons.md` beside it rewritten on every record. */
export function openLessons(file) {
  return {
    file,
    list: () => readLessons(file),
    floor(check) {
      try {
        return Math.max(0, ...readLessons(file).filter((lesson) => lesson.kind === 'timeout' && lesson.check === check.name).map((lesson) => lesson.floorMs ?? 0));
      } catch {
        return 0;
      }
    },
    record(check, { result, leftovers = [], stopped = false, kind: named = null, what, at = Date.now(), limitMs = check.timeoutMs }) {
      try {
        const kind = named ?? classify({ ...result, leftovers, stopped, run: testRun(check, `${result?.stdout ?? ''}\n${result?.stderr ?? ''}`) });
        if (!kind) return null;
        const lessons = readLessons(file);
        let lesson = lessons.find((candidate) => candidate.kind === kind && candidate.check === check.name);
        if (lesson) Object.assign(lesson, { count: lesson.count + 1, lastSeen: at, what });
        else lessons.push((lesson = { kind, check: check.name, count: 1, firstSeen: at, lastSeen: at, what, ...adviceOf(kind) }));
        const change = kind === 'timeout' ? applyTimeout(limitMs, check.timeoutMs) : { applied: null, floorMs: null, right: null };
        lesson.applied = change.applied;
        lesson.right = change.right ?? adviceOf(kind).right;
        if (change.floorMs !== null) lesson.floorMs = Math.max(lesson.floorMs ?? 0, change.floorMs);
        mkdirSync(dirname(file), { recursive: true });
        write(file, `${JSON.stringify(lessons, null, 2)}\n`);
        write(join(dirname(file), 'lessons.md'), renderMarkdown(lessons));
        return kind;
      } catch {
        return null;
      }
    },
  };
}

export function lessonsFile(folder) {
  return join(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder), 'autopilot', 'lessons.json');
}

/** The lessons of the repository `folder` belongs to, or none when `folder` is not in one. */
export function lessonsOf(folder) {
  try {
    return existsSync(folder) ? openLessons(lessonsFile(folder)) : null;
  } catch {
    return null;
  }
}
