// Whether the installed kit is behind the newest release of its source, and the open task that moves it.

import { config } from '../config/active.mjs';
import { readLock } from '../kit/project.mjs';
import { run } from '../shell.mjs';
import { text } from '../service/texts.mjs';
import { latestTag, releaseNumber } from './latest.mjs';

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

/** `{current, latest, task}` when the lock's tag is older than the newest release of its source, else null; never throws. */
export function kitUpdate(context) {
  try {
    const lock = readLock(context.root);
    if (!lock) return null;
    const latest = latestTag(context, lock.source);
    const behind = latest && releaseNumber(lock.tag) !== null && releaseNumber(lock.tag) < releaseNumber(latest);
    return behind ? { current: lock.tag, latest, task: openTask(context.root, latest) } : null;
  } catch {
    return null;
  }
}

export const kitUpdateText = ({ current, latest }) => text('startKitUpdate', { current, latest });
