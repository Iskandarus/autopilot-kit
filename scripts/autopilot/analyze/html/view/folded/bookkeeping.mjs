// The bookkeeping figures and the notes of the report, folded under one details block.

import { text } from '../../../../service/texts.mjs';
import { escape, ratioPercent, shortTokens } from '../../format.mjs';

const limitsKnown = (metrics) => metrics.limit5h !== null || metrics.limit7d !== null;

export function bookkeeping(metrics) {
  const tokens = [metrics.tokens.input, metrics.tokens.output, metrics.tokens.cacheWrite, metrics.tokens.cacheRead].map(shortTokens).join(', ');
  const facts = [
    ['reportFactTokens', tokens],
    ['reportFactSkipped', metrics.skippedLines],
    ['reportFactUnpriced', metrics.unpriced.join(', ') || text('reportNone')],
    ['reportFactAttribution', Object.values(metrics.attribution).join(', ')],
    ['reportFactGeneral', (metrics.generalAgents ?? []).length],
    ['reportFactWakeUps', `${metrics.wakeUps.agents}, ${metrics.wakeUps.other}`],
    ['reportFactInterruptions', metrics.interruptions],
    ['reportFactCacheLead', ratioPercent(metrics.cacheHits.lead)],
    ['reportFactCacheAll', ratioPercent(metrics.cacheHits.all)],
  ];
  const notes = [
    ...(limitsKnown(metrics) ? [] : [text('reportNoteLimits')]),
    ...((metrics.sessions ?? []).length > 0 ? [text('reportNoteEstimate')] : []),
    ...(metrics.unpriced.length > 0 ? [text('reportNoteUnpriced', { models: metrics.unpriced.join(', ') })] : []),
  ];
  const list = facts.map(([key, value]) => `<dt>${escape(text(key))}</dt><dd>${escape(value)}</dd>`).join('');
  return `<details><summary>${escape(text('reportBookkeeping'))}</summary>${notes.map((note) => `<p class="note">${escape(note)}</p>`).join('')}<dl>${list}</dl></details>`;
}
