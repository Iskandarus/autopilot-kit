// A long text for the bot in notices the service takes whole: each a head and a part of the text, so that the parts joined are the text.

import { MOST_LOST, NOTICE_LIMIT, escapedLength, fitsNotice, noticeLength } from './measure.mjs';

export const PART_LIMIT = 3500;
const NO_ROOM = 'The head of a notice leaves no room for its text, so nothing was sent.';

/** The end of the longest start of `rest` within the limit of a part that could fit after `head` if it held no code. */
function reachOf(head, rest) {
  let length = escapedLength(head);
  let end = 0;
  for (const character of rest) {
    length += escapedLength(character);
    if (length > NOTICE_LIMIT || end + character.length > PART_LIMIT) break;
    end += character.length;
  }
  return end;
}

/** The end of the longest start of `rest` that fits after `head`, 0 when none does; never inside a character, half of which counts as the whole. */
function roomOf(head, rest) {
  let end = reachOf(head, rest);
  while (end > 0) {
    const over = noticeLength(head + rest.slice(0, end)) - NOTICE_LIMIT;
    if (over <= 0) return end;
    end -= Math.ceil(over / MOST_LOST);
  }
  return 0;
}

function endOfPart(head, rest) {
  const room = roomOf(head, rest);
  if (room === rest.length) return room;
  for (let end = room; end > room / 2; end -= 1) if (rest[end - 1] === '\n' && fitsNotice(head + rest.slice(0, end))) return end;
  return room;
}

function partsOf(text, headOf) {
  const parts = [];
  let rest = text;
  while (rest !== '') {
    const end = endOfPart(headOf(parts.length + 1), rest);
    if (end === 0) throw new Error(NO_ROOM);
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return parts;
}

/** The notices that carry `text` whole, each starting with `headOf(part, parts)`, a part ending at a line break when one falls in the second half of its room; throws when a head leaves no room for a character. */
export function noticesOf(text, headOf) {
  const whole = `${headOf(1, 1)}${text}`;
  if (text.length <= PART_LIMIT && fitsNotice(whole)) return [whole];
  for (let count = 9; ; count = count * 10 + 9) {
    const parts = partsOf(text, (part) => headOf(part, count));
    const notices = parts.map((part, index) => `${headOf(index + 1, parts.length)}${part}`);
    if (notices.length > 0 && notices.every(fitsNotice)) return notices;
    if (count > text.length) throw new Error(NO_ROOM);
  }
}
