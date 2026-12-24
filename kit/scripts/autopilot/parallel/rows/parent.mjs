// Tells a parent issue whose only criterion is that its sub-issues are closed.

const DONE_WHEN = /^##\s+Done when\s*$/im;
const NEXT_HEADING = /^##\s/m;
const BULLET = /^\s*(?:[-*]|\d+[.)])\s+\S/;
const NAMES_SUBISSUES = /sub-?issues?|child(?:ren)?/i;

export function doneWhenBullets(body) {
  const start = DONE_WHEN.exec(body ?? '');
  if (!start) return [];
  const rest = body.slice(start.index + start[0].length);
  const end = NEXT_HEADING.exec(rest);
  return (end ? rest.slice(0, end.index) : rest).split('\n').filter((line) => BULLET.test(line));
}

export function namesOnlySubissues(body) {
  const bullets = doneWhenBullets(body);
  return bullets.length === 1 && NAMES_SUBISSUES.test(bullets[0]);
}

export const isPlainParent = (body, openChildren) => openChildren.length > 0 && namesOnlySubissues(body);
