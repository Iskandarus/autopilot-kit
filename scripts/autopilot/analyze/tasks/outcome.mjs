// What became of a task in a run: its pull request, whether it was merged or waits for the owner, and how often it was sent back.

const lastIndex = (events, name) => events.findLastIndex((event) => event.event === name);

export function outcomeOf(events, issue, agents) {
  const own = events.filter((event) => event.issue !== undefined && String(event.issue) === String(issue));
  const ready = lastIndex(own, 'ready');
  const merged = lastIndex(own, 'merged');
  const sentBack = own.filter((event) => event.event === 'sent_back').length;
  const pr = own.findLast((event) => (event.event === 'ready' || event.event === 'merged') && Number.isFinite(event.pr))?.pr ?? null;
  const outcome = pickOutcome({ ready, merged, sentBack, agents });
  return { pr, outcome, sentBack };
}

function pickOutcome({ ready, merged, sentBack, agents }) {
  if (merged >= 0 && merged > ready) return 'merged';
  if (ready >= 0) return 'waiting';
  if (sentBack > 0) return 'sent_back';
  return agents > 0 ? 'in_progress' : null;
}
