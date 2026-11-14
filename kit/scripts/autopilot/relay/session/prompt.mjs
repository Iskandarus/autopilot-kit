// The prompt of an interactive session as one command line argument: whole when cmd passes it, otherwise written to a file the argument points at.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PROMPT_LIMIT = 1000;
const UNSAFE_FOR_CMD = /["%^&|<>!\r\n]/;

const passes = (text) => text.length <= PROMPT_LIMIT && !UNSAFE_FOR_CMD.test(text);

export const promptFileOf = (runs, id) => join(runs, 'prompts', `session-${id}.md`);

export function promptArg(runs, id, prompt) {
  if (passes(prompt)) return prompt;
  const file = promptFileOf(runs, id);
  mkdirSync(join(runs, 'prompts'), { recursive: true });
  writeFileSync(file, prompt);
  const first = prompt.split(/\r?\n/)[0];
  return first.trim() && passes(first) ? `${first}; the full prompt is in ${file}, read it first` : `Read ${file} and follow it exactly.`;
}
