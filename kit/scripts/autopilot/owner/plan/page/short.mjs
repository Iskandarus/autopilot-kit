// The short texts of the page of a plan: the key `short` of the file of `--ru-file <file>`, checked against the tasks of the plan.

import { byNumber, entryOf, isRussian, lengthOf, oneLine } from '../russian.mjs';

export const SHORT_PARTS = ['Trade-offs', 'Decisions', 'Limits'];

const LEAD_LIMIT = 500;
const SENTENCE_LIMIT = 160;
const POINT_LIMIT = 240;
const POINTS_LIMIT = 8;

const isPoints = (value) => Array.isArray(value) && value.length > 0 && value.every(isRussian);

/** The parts and then the tasks as `{path, entry, sentence}`, `sentence` being the key of the one text beside the points. */
const blocksOf = ({ tasks }, short) => [
  ...SHORT_PARTS.map((part) => ({ path: `short.${part}`, entry: entryOf(short[part]), sentence: 'sentence' })),
  ...byNumber(tasks).map(({ number }) => ({ path: `short.tasks.${number}`, entry: entryOf(entryOf(short.tasks)[number]), sentence: 'outcome' })),
];

const gapsOf = (short, blocks) => [
  ...(isRussian(short.lead) ? [] : ['short.lead']),
  ...blocks.flatMap(({ path, entry, sentence }) => [...(isRussian(entry[sentence]) ? [] : [`${path}.${sentence}`]), ...(isPoints(entry.points) ? [] : [`${path}.points`])]),
];

function extraOf(short, blocks) {
  const known = blocks.map(({ path }) => path);
  return [
    ...Object.keys(short).filter((key) => !['lead', ...SHORT_PARTS, 'tasks'].includes(key)).map((key) => `short.${key}`),
    ...[...SHORT_PARTS.map((part) => `short.${part}`), ...Object.keys(short.tasks).map((number) => `short.tasks.${number}`)].flatMap((path) => {
      if (!known.includes(path)) return [path];
      const { entry, sentence } = blocks[known.indexOf(path)];
      return Object.keys(entry).filter((key) => key !== sentence && key !== 'points').map((key) => `${path}.${key}`);
    }),
  ];
}

function longReason(short, blocks) {
  const limited = [
    ['short.lead', short.lead, LEAD_LIMIT],
    ...blocks.flatMap(({ path, entry, sentence }) => [
      [`${path}.${sentence}`, entry[sentence], SENTENCE_LIMIT],
      [`${path}.points`, entry.points, POINTS_LIMIT],
      ...entry.points.map((point, index) => [`${path}.points[${index}]`, point, POINT_LIMIT]),
    ]),
  ];
  for (const [path, value, limit] of limited) {
    const [length, noun] = Array.isArray(value) ? [value.length, 'points'] : [lengthOf(oneLine(value)), 'characters'];
    if (length > limit) return `${path} ${noun === 'points' ? 'holds' : 'has'} ${length} ${noun}, and the page takes ${limit}, so nothing was sent.`;
  }
  return null;
}

/** The reason the short texts of a plan with its Russian file as `given` do not fit its page, or null. */
export function shortReason(russian) {
  const short = entryOf(russian.given.short);
  const blocks = blocksOf(russian, short);
  const gaps = gapsOf(short, blocks);
  if (gaps.length > 0) return `The short texts of plan ${russian.number} are not complete, so nothing was sent. Missing: ${gaps.join(', ')}.`;
  const extra = extraOf(short, blocks);
  if (extra.length > 0) return `The short texts of plan ${russian.number} hold ${extra.join(', ')}, which the page has no place for, so nothing was sent.`;
  return longReason(short, blocks);
}
