// Which paths of a git index the entries of `secretFiles` name: every position of a path an entry reaches is followed at once, so the time grows with their lengths alone.

/** An entry of `secretFiles` read without its "." and empty segments. */
const plainEntry = (entry) => entry.split('/').filter((segment) => segment !== '' && segment !== '.').join('/');

/** The UTF-8 bytes of `text`, one character each, as the paths of git are read here. */
const byteText = (text) => Buffer.from(text, 'utf8').toString('latin1');

const lowerCase = (bytes) => bytes.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

const TOKENS = /(?:\*{2,}\/)+|\*+|\?|\[[!^]?\]?(?:\[:[^\]]*:\]|[^\]])*\]|\[|[^*?[]+/g;

const isLiteral = (token) => token === '[' || !/^[*?[]/.test(token);

/** Each step of an entry takes the positions reached so far, ascending and each once, and gives those reached after it the same way. */
const literal = (text) => (path, starts) => starts.filter((at) => path.startsWith(text, at)).map((at) => at + text.length);

function anything(path, [first]) {
  const ends = [];
  for (let end = first; end <= path.length; end += 1) ends.push(end);
  return ends;
}

function anyFolders(path, starts) {
  const ends = [];
  let next = 0;
  for (let end = starts[0]; end <= path.length; end += 1) {
    const isStart = starts[next] === end;
    if (isStart) next += 1;
    if (isStart || path[end - 1] === '/') ends.push(end);
  }
  return ends;
}

const isLaterByte = (byte) => byte >= '\x80' && byte < '\xc0';

/** One byte that `accepts` takes, or, when `letters` is true, a letter outside ASCII up to any of its later bytes. */
const oneOf = (accepts, letters) => (path, starts) => {
  const ends = [];
  const reach = (end) => {
    if (ends.length === 0 || end > ends.at(-1)) ends.push(end);
  };
  for (const at of starts) {
    if (at < path.length && accepts(path[at])) reach(at + 1);
    if (letters && path[at] >= '\xc0') for (let later = at + 1; isLaterByte(path[later]); later += 1) reach(later + 1);
  }
  return ends;
};

const anyOne = oneOf(() => true, true);

const together = (some, others) => [...new Set([...some, ...others])].sort((one, other) => one - other);

/** What a bracket lists, a character or a range at a time, each by its first and its last byte. */
const rangesOf = (listed) => [...listed.matchAll(/(.)(?:-(.))?/gs)].map(([, from, to = from]) => [from, to]);

function listedBytes(ranges) {
  const bytes = new Set();
  for (const [from, to] of ranges) {
    for (let code = from.charCodeAt(0); code <= to.charCodeAt(0); code += 1) bytes.add(lowerCase(String.fromCharCode(code)));
  }
  return bytes;
}

/** A bracket of a pattern: the name written so, or one character it lists; any one character when it is negated or holds a class or a range that runs backwards. */
function bracket(token) {
  const listed = token.slice(1, -1);
  const ranges = rangesOf(listed);
  const bytes = listedBytes(ranges);
  const anyAtAll = /^[!^]|\[:/.test(listed) || ranges.some(([from, to]) => from > to);
  const one = anyAtAll ? anyOne : oneOf((byte) => bytes.has(byte), /[\x80-\xff]/.test(listed));
  const written = literal(lowerCase(token));
  return (path, starts) => together(written(path, starts), one(path, starts));
}

function stepOf(token) {
  if (isLiteral(token)) return literal(lowerCase(token));
  if (token === '?') return anyOne;
  if (token.startsWith('[')) return bracket(token);
  return token.endsWith('/') ? anyFolders : anything;
}

const tokensOf = (entry) => byteText(plainEntry(entry)).match(TOKENS) ?? [];

/** The texts every path that `tokens` name holds. */
const literalsOf = (tokens) => tokens.filter(isLiteral).map(lowerCase);

/** Whether a path in lower case is named by `tokens`, itself or by a folder above it. */
function entryMatcher(tokens) {
  const literals = literalsOf(tokens);
  const steps = tokens.map(stepOf);
  return (path) => {
    if (!literals.every((text) => path.includes(text))) return false;
    let reached = [0];
    for (const step of steps) {
      reached = step(path, reached);
      if (reached.length === 0) return false;
    }
    return reached.some((at) => at === path.length || path[at] === '/');
  };
}

const longest = (texts) => texts.reduce((one, other) => (other.length > one.length ? other : one), '');

const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** What tells whether the bytes of a path from the root, one character each, are named by an entry of `secretFiles`, itself or by a folder above it, in any case of an ASCII letter. */
export function secretFileMatcher(secretFiles) {
  const entries = secretFiles.map(tokensOf);
  const matchers = entries.map(entryMatcher);
  const worthReading = new RegExp(entries.map((tokens) => escaped(longest(literalsOf(tokens)))).join('|'));
  return (path) => {
    const lower = lowerCase(path);
    return worthReading.test(lower) && matchers.some((names) => names(lower));
  };
}
