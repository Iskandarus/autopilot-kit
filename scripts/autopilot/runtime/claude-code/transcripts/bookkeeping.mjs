// Tells the requests that only kept the run journal: every tool call of the request edits the journal or appends an event, and nothing else.

const JOURNAL = /run-\d{4}-\d{2}-\d{2}-\d{4}\.md(?![\w.])/;
const JOURNAL_TARGET = new RegExp(`>>?\\s*["']?[^\\s"'|&;]*${JOURNAL.source}`);
const LOG_STEP = /^node\s+\S*skill\.mjs["']?\s+log\b/;
const IN_PLACE = /^(sed|perl)\b.*\s-\w*i/;
const READERS = /^(cat|grep|tail|head|sed|wc)\b/;
const SILENT = /^(cd|echo|printf|true)\b/;
const FILTERS = /^(head|tail|grep|od|wc|sort|cut)\b/;
const HEREDOC = /(?<!<)<<(?!<)-?\s*(['"]?)(\w+)\1/;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit']);

function withoutHeredocs(command) {
  const kept = [];
  let end = null;
  for (const line of command.split('\n')) {
    if (end !== null) {
      if (line.trim() === end) end = null;
      continue;
    }
    kept.push(line);
    end = line.match(HEREDOC)?.[2] ?? null;
  }
  return kept.join('\n');
}

function segmentsOf(command) {
  const text = withoutHeredocs(command);
  const segments = [];
  let current = '';
  let piped = false;
  let quote = null;
  const close = (pipe) => {
    segments.push({ text: current.trim(), piped });
    current = '';
    piped = pipe;
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (quote) {
      if (char === '\\' && quote === '"') {
        current += char + (text[at + 1] ?? '');
        at += 1;
      } else {
        if (char === quote) quote = null;
        current += char;
      }
    } else if (char === '\\') {
      current += char + (text[at + 1] ?? '');
      at += 1;
    } else if (char === "'" || char === '"') {
      quote = char;
      current += char;
    } else if ('&|;\n'.includes(char) && !(char === '&' && text[at - 1] === '>')) {
      close(char === '|' && text[at + 1] !== '|' && text[at - 1] !== '|');
    } else {
      current += char;
    }
  }
  close(false);
  return segments.filter(({ text: segment }) => segment !== '');
}

function kindOf({ text: segment, piped }) {
  if (LOG_STEP.test(segment)) return 'keep';
  if (piped && FILTERS.test(segment)) return 'silent';
  if (JOURNAL.test(segment)) {
    if (JOURNAL_TARGET.test(segment) || IN_PLACE.test(segment) || /^tee\b/.test(segment)) return 'keep';
    if (READERS.test(segment)) return 'silent';
  }
  return SILENT.test(segment) && !/>/.test(segment.replace(/\d?>&?\d|\d?>\s*\/dev\/null/g, '')) ? 'silent' : 'work';
}

function kindsOf(command) {
  const variables = new Map();
  return segmentsOf(command).map((segment) => {
    const text = segment.text.replace(/\$\{?(\w+)\}?/g, (whole, name) => variables.get(name) ?? whole);
    const assigned = text.match(/^(\w+)=(\S+)$/);
    if (!assigned) return kindOf({ ...segment, text });
    variables.set(assigned[1], assigned[2]);
    return 'silent';
  });
}

function keepsJournalOnly({ name, input }) {
  if (EDIT_TOOLS.has(name)) return JOURNAL.test(input?.file_path ?? '');
  if (name !== 'Bash' || typeof input?.command !== 'string') return false;
  const kinds = kindsOf(input.command);
  return kinds.includes('keep') && !kinds.includes('work');
}

export const journalOnly = (calls) => calls.length > 0 && calls.every(keepsJournalOnly);
