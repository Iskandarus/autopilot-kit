// The history and the lessons a run is recorded in: the ones a caller gives, else the folder named by AUTOPILOT_HEAVY_DIR, else those of the repository `folder` is in.

import { join } from 'node:path';
import { historyOf, openHistory } from '../history/store.mjs';
import { lessonsOf, openLessons } from '../lessons/store.mjs';

/** `{ history, lessons }` for `folder`; either may be null when no store can be found. */
export function storesOf({ history, lessons } = {}, folder, env = process.env) {
  const heavy = env.AUTOPILOT_HEAVY_DIR;
  return {
    history: history ?? (heavy ? openHistory(join(heavy, 'history.json')) : historyOf(folder)),
    lessons: lessons ?? (heavy ? openLessons(join(heavy, 'lessons.json')) : lessonsOf(folder)),
  };
}
