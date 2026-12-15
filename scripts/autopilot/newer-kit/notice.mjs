// Whether the installed kit is behind the newest release of its source, and the open task that moves it.

import { config } from '../config/active.mjs';
import { readLock } from '../kit/project.mjs';
import { run } from '../shell.mjs';
import { text } from '../service/texts.mjs';
import { latestTag } from './latest.mjs';
import { neededBy } from './needed-by.mjs';
import { compareReleases } from './release.mjs';

export const updateTitle = (latest) => `Move the installed autopilot kit to ${latest}`;

function openTask(root, latest) {
  try {
    const title = updateTitle(latest).split(' ').join('+');
    const query = [`repo:${config().repository}`, 'is:issue', 'is:open', 'in:title', `%22${title}%22`].join('+');
    const result = run('gh', ['api', `search/issues?q=${query}`], { cwd: root });
    if (!result.ok) return null;
    return JSON.parse(result.stdout).items.find((issue) => issue.title === updateTitle(latest))?.number ?? null;
  } catch {
    return null;
  }
}

/** `{current, latest, task}`, with `neededBy` when the newest tag names whom it is for, when the lock's tag is older than the newest release of its source, else null; never throws. */
export function kitUpdate(context) {
  try {
    const lock = readLock(context.root);
    if (!lock) return null;
    const latest = latestTag(context, lock.source);
    const behind = latest && compareReleases(lock.tag, latest) < 0;
    if (!behind) return null;
    const line = neededBy(context, lock.source, latest);
    return { current: lock.tag, latest, task: openTask(context.root, latest), ...(line ? { neededBy: line } : {}) };
  } catch {
    return null;
  }
}

export const kitUpdateText = ({ current, latest }) => text('startKitUpdate', { current, latest });
