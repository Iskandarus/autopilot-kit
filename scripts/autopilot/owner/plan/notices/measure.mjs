// The length of a notice as the service counts it: the characters of the HTML it sends to Telegram, never less than the service comes to.

export const NOTICE_LIMIT = 3900;

const CODE = /```[\s\S]+?```|(?<!`)`[^`\n]+`(?!`)/g;
const FENCE = '```';
const FENCE_TAGS = '<pre></pre>'.length - 2 * FENCE.length;
const SPAN_TAGS = '<code></code>'.length - 2;

/** The most the length of a notice falls when the last code unit of its text goes: a closing backtick and the tags of its code span. */
export const MOST_LOST = 1 + SPAN_TAGS;

const ESCAPED = { '&': '&amp;'.length, '<': '&lt;'.length, '>': '&gt;'.length };

/** The characters `text` takes once `&`, `<` and `>` are escaped, its code left as it is. */
export function escapedLength(text) {
  let length = 0;
  for (const character of text) length += ESCAPED[character] ?? 1;
  return length;
}

/** The characters the whole `notice` takes with its code in tags; it can fall as text is added, when a closing fence swallows code spans. */
export function noticeLength(notice) {
  let length = escapedLength(notice);
  for (const [code] of notice.matchAll(CODE)) length += code.startsWith(FENCE) ? FENCE_TAGS : SPAN_TAGS;
  return length;
}

export const fitsNotice = (notice) => noticeLength(notice) <= NOTICE_LIMIT;
