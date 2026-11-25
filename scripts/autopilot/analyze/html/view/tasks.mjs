// The one-line summary of a task: its pull request, outcome, rounds, questions and sent-back count.

import { text } from '../../../service/texts.mjs';

const OUTCOMES = { merged: 'reportOutcomeMerged', waiting: 'reportOutcomeWaiting', sent_back: 'reportOutcomeSentBack', in_progress: 'reportOutcomeProgress' };

export function taskMeta(task) {
  const pr = task.pr === null || task.pr === undefined ? text('reportNoPr') : `PR ${task.pr}`;
  return text('reportTaskMeta', { pr, outcome: text(OUTCOMES[task.outcome]), rounds: task.rounds, questions: task.questions ?? 0, sentBack: task.sentBack ?? 0 });
}
