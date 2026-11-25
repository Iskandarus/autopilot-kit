// Assembles the HTML report: the head, the tiles, the timeline, the charts, what was done and the folded details.

import { text } from '../../service/texts.mjs';
import { chartsSection } from './charts/charts.mjs';
import { SCRIPT } from './client/script.mjs';
import { escape } from './format.mjs';
import { STYLE } from './style/styles.mjs';
import { timelineOf } from './timeline.mjs';
import { head, tiles } from './view/head.mjs';
import { bookkeeping } from './view/folded/bookkeeping.mjs';
import { tablesHtml } from './view/folded/tables.mjs';
import { doneSection } from './view/done/section.mjs';
import { timelineSection } from './view/timeline.mjs';

export function buildPage(metrics, { titles = {}, tables = [] } = {}) {
  const title = escape(text('reportTitle', { run: metrics.run }));
  const timeline = timelineSection(timelineOf(metrics), { metrics, titles });
  const body = [head(metrics), tiles(metrics), timeline, chartsSection(metrics, titles), doneSection(metrics, titles), bookkeeping(metrics), tablesHtml(tables)].join('');
  const meta = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">';
  return `<!doctype html><html lang="ru"><head>${meta}<title>${title}</title><style>${STYLE}</style></head><body><main>${body}</main><script>${SCRIPT}</script></body></html>\n`;
}
