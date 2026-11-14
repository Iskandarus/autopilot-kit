// The terminal the relay was started from: whether standard input is one, and a question asked on it.

import { createInterface } from 'node:readline';

export function processTerminal(input = process.stdin, output = process.stdout) {
  return {
    isTTY: Boolean(input.isTTY),
    ask: (prompt) => new Promise((resolve) => {
      const lines = createInterface({ input, output });
      lines.once('close', () => resolve(''));
      lines.question(prompt, (answer) => {
        resolve(answer);
        lines.close();
      });
    }),
  };
}
