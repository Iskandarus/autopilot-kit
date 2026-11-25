// The Russian words for the titles and column heads of the full tables, keyed by their English names.

import { text } from '../../../../service/texts.mjs';

const COMPARISON = 'API-equivalent cost (comparison only, not the subscription price)';
const JOURNAL_ONLY = 'Lead requests spent only on the journal';
const LABELS = {
  'Per task': 'reportTablePerTask',
  'Per role': 'reportTablePerRole',
  'Per model': 'reportTablePerModel',
  'Per session': 'reportTablePerSession',
  'Per agent': 'reportTablePerAgent',
  'Unassigned agents': 'reportTableUnassigned',
  'General-purpose agents': 'reportTableGeneral',
  'Questions that may repeat a decision': 'reportTableRepeats',
  Task: 'reportColTask',
  Role: 'reportColRole',
  Model: 'reportColModel',
  Session: 'reportColSession',
  Agent: 'reportColAgent',
  Description: 'reportColDescription',
  Question: 'reportColQuestion',
  'Decisions sharing its words': 'reportColDecisions',
  'Share of 5h limit': 'reportColShare5h',
  'Share of week limit': 'reportColShare7d',
  'Share of run': 'reportColShareRun',
  Input: 'reportColInput',
  Output: 'reportColOutput',
  'Cache writes': 'reportColCacheWrites',
  'Cache reads': 'reportColCacheReads',
  [COMPARISON]: 'reportColCost',
  Questions: 'reportColQuestions',
  Rounds: 'reportColRounds',
  Agents: 'reportColAgents',
  'Lead wake-ups': 'reportColWakeUps',
  'Lead model': 'reportColLeadModel',
  Handed: 'reportColHanded',
  'Lead share of 5h limit per task handed': 'reportColLeadShare5h',
  'Lead share of week limit per task handed': 'reportColLeadShare7d',
  [JOURNAL_ONLY]: 'reportColJournalOnly',
  'Rounds per task': 'reportColRoundsPerTask',
  'Rejected by the Lead': 'reportColRejected',
  'Came back': 'reportColCameBack',
  'Lead context at start, k tokens': 'reportColContextStart',
  'Lead context peak, k tokens': 'reportColContextPeak',
  'Lead context at end, k tokens': 'reportColContextEnd',
  'Lead context average, k tokens': 'reportColContextAverage',
  Requests: 'reportColRequests',
  'Peak context, k tokens': 'reportColPeak',
  'Context at last request, k tokens': 'reportColLast',
};

export const label = (name) => (LABELS[name] ? text(LABELS[name]) : name);
