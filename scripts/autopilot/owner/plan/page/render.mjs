// The page of a plan for the owner: what changes and what merges without a press at the top, the details of each task and part folded, the full Russian text folded at the bottom.

import { projectName } from '../../../config/active.mjs';
import { text } from '../../../service/texts.mjs';
import { PART_KEYS, markedLines, oneLine, pathLines } from '../russian.mjs';
import { PLAN_PARTS } from '../sections.mjs';
import { inline, list, longText } from './markup.mjs';
import { SHORT_PARTS } from './short.mjs';
import { STYLE } from './style.mjs';

const PART_NAMES = { 'Trade-offs': 'planPageTradeOffs', Decisions: 'planPageDecisions', Limits: 'planPageLimits' };

const paragraph = (name, value) => `<p class="${name}">${inline(value)}</p>`;

const heading = (key) => `<h2>${inline(text(key))}</h2>`;

const folded = (name, sentence, inside) => `<details><summary><b>${inline(name)}</b>\n<span>${inline(oneLine(sentence))}</span></summary>\n<div class="in">\n${inside.join('\n')}\n</div></details>`;

const inCode = (path) => `\`${path}\``;

const titleOf = ({ number }, given) => `${number}. ${oneLine(given.tasks[number].title)}`;

function markedBlock(russian) {
  const { security, owner } = markedLines(russian);
  const lines = [...security, ...owner];
  return lines.length > 0 ? [`<div class="note">\n${lines.map((line) => `<p>${inline(line)}</p>`).join('\n')}\n</div>`] : [];
}

function foldedTask(task, given) {
  const { outcome, points } = given.short.tasks[task.number];
  return folded(titleOf(task, given), outcome, [list(points.map(oneLine)), ...pathLines(task, inCode).map((line) => paragraph('paths', line))]);
}

const foldedPart = (part, { sentence, points }) => folded(text(PART_NAMES[part]), sentence, [list(points.map(oneLine))]);

const fullText = ({ tasks, given }) => [
  ...PLAN_PARTS.flatMap((part) => [`<h3>${inline(text(PART_KEYS[part]))}</h3>`, longText(given.plan[part])]),
  ...tasks.flatMap((task) => [`<h3>${inline(titleOf(task, given))}</h3>`, longText(given.tasks[task.number].doneWhen)]),
];

/** The HTML document of the plan `russian`, with its `version` unless that is null. */
export function pageOf(russian, version) {
  const { number, title, tasks, given } = russian;
  const values = { project: projectName(), plan: number, tasks: tasks.length };
  const meta = version === null ? text('planPageMeta', values) : text('planPageMetaVersion', { ...values, version });
  const body = [
    paragraph('meta', meta),
    `<h1>${inline(title)}</h1>`,
    paragraph('lead', oneLine(given.short.lead)),
    ...markedBlock(russian),
    heading('planPageWork'),
    ...tasks.map((task) => foldedTask(task, given)),
    heading('planPageKnow'),
    ...SHORT_PARTS.map((part) => foldedPart(part, given.short[part])),
    heading('planPageExact'),
    folded(text('planPageFull'), text('planPageFullNote'), fullText(russian)),
  ];
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${inline(meta)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body.join('\n')}
</main>
</body>
</html>
`;
}
