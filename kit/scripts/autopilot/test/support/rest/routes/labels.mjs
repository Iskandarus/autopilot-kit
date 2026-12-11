// The fake's REST labels: one made in the repository, and those of an issue, added from the JSON on stdin and removed by name with 404 for a label the issue lacks, as GitHub answers.

import { httpError, json } from '../answers.mjs';

const listed = (target) => json(target.labels.map((name) => ({ name })));

export default ({ issue, journal }) => [
  ['POST', /^labels$/, (_, { input }) => json(JSON.parse(input))],
  ['POST', /^issues\/(\d+)\/labels$/, ([, number], { input }) => {
    const target = issue(Number(number));
    for (const label of JSON.parse(input).labels) {
      target.labels = [...new Set([...target.labels, label])];
      journal.push(`label ${number} +${label}`);
    }
    return listed(target);
  }],
  ['DELETE', /^issues\/(\d+)\/labels\/([^/]+)$/, ([, number, name]) => {
    const target = issue(Number(number));
    const label = decodeURIComponent(name);
    if (!target.labels.includes(label)) return httpError(404, 'Label does not exist');
    target.labels = target.labels.filter((existing) => existing !== label);
    journal.push(`label ${number} -${label}`);
    return listed(target);
  }],
];
