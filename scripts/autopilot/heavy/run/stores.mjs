// The history and the lessons a run is recorded in: the ones a caller gives, else the history of the repository `folder` is in and its lessons, or the lessons of the folder named by AUTOPILOT_HEAVY_DIR.

import { join } from 'node:path';
import { historyOf } from '../history/store.mjs';
import { lessonsOf, openLessons } from '../lessons/store.mjs';

/** `{ history, lessons }` for `folder`, the history opened with `options` as `historyOf` takes them; the lessons may be null when no store can be found. */
export function storesOf({ history, lessons } = {}, folder, env = process.env, options = {}) {
  const heavy = env.AUTOPILOT_HEAVY_DIR;
  return {
    history: history ?? historyOf(folder, options),
    lessons: lessons ?? (heavy ? openLessons(join(heavy, 'lessons.json')) : lessonsOf(folder)),
  };
}
