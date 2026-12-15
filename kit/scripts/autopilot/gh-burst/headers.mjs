// Reads the rate-limit headers of the last response in the text `gh api -i` prints.

const STATUS_LINE = /^HTTP\/\S+\s+\d{3}/;
const NAMES = { limit: 'x-ratelimit-limit', used: 'x-ratelimit-used', remaining: 'x-ratelimit-remaining', reset: 'x-ratelimit-reset' };
const LAST_DATE_SECONDS = 8640000000000;

function lastBlock(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findLastIndex((line) => STATUS_LINE.test(line));
  if (start === -1) return [];
  const end = lines.findIndex((line, at) => at > start && line.trim() === '');
  return lines.slice(start + 1, end === -1 ? undefined : end);
}

/** `{limit, used, remaining, reset, resource}` of the last response in `text`, or null when it holds no complete set. */
export function parseLimitHeaders(text) {
  const values = new Map();
  for (const line of lastBlock(String(text ?? ''))) {
    const colon = line.indexOf(':');
    if (colon > 0) values.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  const numbers = Object.fromEntries(Object.entries(NAMES).map(([key, name]) => [key, values.has(name) && values.get(name) !== '' ? Number(values.get(name)) : NaN]));
  if (!Object.values(numbers).every(Number.isFinite) || numbers.reset > LAST_DATE_SECONDS) return null;
  return { ...numbers, resource: values.get('x-ratelimit-resource') ?? '' };
}
