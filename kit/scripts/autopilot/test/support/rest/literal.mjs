// Answers chosen gh calls with a case's own JSON instead of what the fake builds from its model.

import { replaceRunner } from '../../../shell.mjs';

/** Makes the runner in place answer each command line keyed in `answers` with its value as JSON, wherever the fake answered that line; `answers` is read at each call. */
export function answerLiterally(answers) {
  const inner = replaceRunner(null);
  replaceRunner((command, args, options) => {
    const answer = inner(command, args, options);
    const line = [command, ...args].join(' ');
    return answer.ok && line in answers ? { ...answer, stdout: JSON.stringify(answers[line]) } : answer;
  });
}
