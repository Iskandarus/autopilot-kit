// The task-number rule of check-repo-form.mjs: a hash and digits are reserved for issue numbers, and PHA-<n> for the old tracker's.
// Not read as an issue number: a hash inside an HTML entity, a word or a path, a Markdown anchor, and digits with a leading zero,
// which no issue number has and the colour #000 does; a colour with a letter in it never matches.

const ISSUE_REF = /(?<![&\w/]|\]\()#(\d{1,5})(?![\w-])/g;
const PHA_REF = /\bPHA-\d+/g;

export function taskReferences(file, text) {
  const findings = [];
  text.split('\n').forEach((content, index) => {
    for (const hit of content.matchAll(ISSUE_REF)) {
      if (!hit[1].startsWith('0')) findings.push(`${file}:${index + 1} ${hit[0]}`);
    }
    for (const hit of content.matchAll(PHA_REF)) {
      findings.push(`${file}:${index + 1} ${hit[0]}`);
    }
  });
  return findings;
}
