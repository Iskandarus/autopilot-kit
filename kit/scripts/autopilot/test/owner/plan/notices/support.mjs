// The card world of the plan step seen as the bot shows it: a copy of the rule by which the service turns a notice into the HTML of Telegram and cuts it, and the text the notices carry without their heads.

import { LINK, RU_PARTS, T, carriedText, russianText } from '../card/support.mjs';
import { D1, D2, planText, sha256 } from '../support.mjs';
import { text } from '../../../../service/texts.mjs';

export const SOURCE = { plan: sha256(planText()), tasks: { 501: sha256(D1), 502: sha256(D2) } };
export const LETTER = '\u0430';

const TEXT_LIMIT = 3900;

const escaped = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function block(content) {
  const inner = content.replace(/^[A-Za-z0-9+_.-]+(?=\n)/, '').replace(/^\n/, '').replace(/\n$/, '');
  return inner.trim() === '' ? null : `<pre>${escaped(inner)}</pre>`;
}

/** The HTML of a notice as the service makes it, before its cut. */
export function serviceHtml(notice) {
  const stripped = notice.trim();
  let html = '';
  let last = 0;
  for (const match of stripped.matchAll(/```([\s\S]+?)```|(?<!`)`([^`\n]+)`(?!`)/gu)) {
    const [found, fenced, span] = match;
    html += escaped(stripped.slice(last, match.index)) + (fenced === undefined ? `<code>${escaped(span)}</code>` : block(fenced) ?? escaped(found));
    last = match.index + found.length;
  }
  return html + escaped(stripped.slice(last));
}

export const serviceLength = (notice) => [...serviceHtml(notice)].length;

/** True when the service sends the notice uncut, as HTML and as the raw text it falls back to. */
export const arrivesWhole = (notice) => serviceLength(notice) <= TEXT_LIMIT && [...notice.trim()].length <= TEXT_LIMIT;

/** The texts the notices carry, or null when a head does not name its part and the count under `title`. */
export function partsShown(notices, title = T) {
  const parts = notices.map((notice, index) => {
    const values = { link: LINK, title, tasks: 2, plan: '' };
    const head = notices.length === 1 ? text('planProposed', values) : text('planProposedPart', { ...values, part: index + 1, parts: notices.length });
    return notice.startsWith(head) ? notice.slice(head.length) : null;
  });
  return parts.includes(null) ? null : parts;
}

export const withImplementation = (Implementation, more = {}) => russianText(SOURCE, { ...more, plan: { Implementation } });

const AROUND = carriedText({ ...withImplementation(''), plan: { ...RU_PARTS, Implementation: '' } }).length;

/** A Russian file whose notices carry a text of `length` characters, `start` and then letters in its Implementation. */
export const ofLength = (length, start = '') => withImplementation(start + LETTER.repeat(length - AROUND - start.length));
