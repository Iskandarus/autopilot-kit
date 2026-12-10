// The fake's REST comments of an issue: the model's comments served a page at a time, 30 by default and at most 100, and a new one posted from the JSON on stdin.

import { issueUrl, json } from '../answers.mjs';

const MARKER = /\n\n<!-- autopilot [^>]* -->$/;
const DEFAULT_PAGE = 30;
const LARGEST_PAGE = 100;

const shown = (posted, index) => {
  const id = posted.id ?? index + 1;
  return { id, node_id: posted.node_id ?? `IC_fake${id}`, body: posted.body, html_url: `${issueUrl(posted.issue)}#issuecomment-${id}` };
};

export default ({ model, journal }) => [
  ['GET', /^issues\/(\d+)\/comments$/, ([, number], { query }) => {
    const size = Math.min(Number(query.get('per_page') ?? DEFAULT_PAGE), LARGEST_PAGE);
    const page = Number(query.get('page') ?? 1);
    const all = model.comments.flatMap((posted, index) => (posted.issue === Number(number) ? [shown(posted, index)] : []));
    return json(all.slice((page - 1) * size, page * size));
  }],
  ['POST', /^issues\/(\d+)\/comments$/, ([, number], { input }) => {
    const { body } = JSON.parse(input);
    model.comments.push({ issue: Number(number), body, text: body.replace(MARKER, '') });
    journal.push(`comment ${number}`);
    return json(shown(model.comments.at(-1), model.comments.length - 1));
  }],
];
