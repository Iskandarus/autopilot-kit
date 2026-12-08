// The text of the lessons: the file a brief names and the lines the command prints.

const plain = (text) => String(text).replace(/\s+/g, ' ').replace(/[^\x20-\x7e]/g, '?');

const sentence = (text) => plain(text).replace(/\.+$/, '');

export const lessonLine = ({ kind, check, count, what, why, right, applied }) => `- ${kind} on ${plain(check)} (x${count}): ${sentence(what)}. Why: ${sentence(why)}. Right way: ${sentence(right)}. applied: ${applied ? sentence(applied) : 'no'}`;

export function countsByKind(lessons) {
  const counts = {};
  for (const { kind, count } of lessons) counts[kind] = (counts[kind] ?? 0) + count;
  return counts;
}

export const renderMarkdown = (lessons) => `# Lessons of the autopilot runs\n\n${lessons.map(lessonLine).join('\n')}\n`;
