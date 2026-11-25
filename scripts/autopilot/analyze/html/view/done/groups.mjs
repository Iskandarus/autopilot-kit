// What was done as data: the tasks of a run grouped by outcome, each group sorted by share of the run.

import { UNASSIGNED } from '../../../attribute/attribute.mjs';

const GROUPS = [
  { key: 'merged', label: 'reportDoneGroupMerged', outcomes: ['merged'] },
  { key: 'waiting', label: 'reportDoneGroupWaiting', outcomes: ['waiting'] },
  { key: 'sent_back', label: 'reportDoneGroupSentBack', outcomes: ['sent_back'] },
  { key: 'in_progress', label: 'reportDoneGroupProgress', outcomes: ['in_progress'] },
  { key: 'idle', label: 'reportDoneGroupIdle', outcomes: [null, undefined], folded: true },
];

const shareOf = (task) => task.runShare ?? 0;

export function doneView(tasks) {
  const entries = Object.entries(tasks).filter(([key]) => key !== UNASSIGNED);
  return GROUPS.map(({ key, label, outcomes, folded = false }) => {
    const rows = entries.filter(([, task]) => outcomes.includes(task.outcome))
      .sort(([keyA, a], [keyB, b]) => shareOf(b) - shareOf(a) || (keyA < keyB ? -1 : 1))
      .map(([id, task]) => ({ key: id, task }));
    return { key, label, folded, count: rows.length, rows };
  }).filter((group) => group.count > 0);
}
