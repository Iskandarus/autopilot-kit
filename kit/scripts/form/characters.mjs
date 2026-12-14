// The character rule of the repository: only what a keyboard types, nothing else.
// Shared by check-repo-form.mjs over the files git knows and by
// check-commit-messages.mjs over commit messages.

const PRINTABLE_MAX = 126;
const DELETE = 127;
const BOM = 0xfeff;

function isControl(code) {
  return code < 32 || code === DELETE;
}

function pointLabel(code, atStart) {
  const point = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
  if (code === BOM && atStart) return `${point} (UTF-8 BOM)`;
  if (isControl(code)) return `${point} (control character)`;
  return point;
}

/// The first `limit` characters of `text` that a keyboard cannot type, as `where:line:column U+XXXX`.
export function characterFindings(where, text, options = {}) {
  const limit = options.limit ?? 3;
  const rejectControl = options.rejectControl ?? false;
  const permittedControls = options.permittedControls ?? '\n';
  const maxCodePoint = options.maxCodePoint ?? PRINTABLE_MAX;
  const findings = [];
  let line = 1;
  let column = 1;
  for (const character of text) {
    const code = character.codePointAt(0);
    const untypable = isControl(code)
      ? rejectControl && !permittedControls.includes(character)
      : code > maxCodePoint;
    if (untypable) {
      const atStart = line === 1 && column === 1;
      findings.push(`${where}:${line}:${column} ${pointLabel(code, atStart)}`);
      if (findings.length >= limit) break;
    }
    if (character === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return findings;
}
