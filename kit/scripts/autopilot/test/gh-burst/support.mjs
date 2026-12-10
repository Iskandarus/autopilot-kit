import { replacePause, replaceRunner } from '../../shell.mjs';

export const refusing = (stderr) => ({ ok: false, status: 1, timedOut: false, stdout: '', stderr });
export const answering = (stdout = '') => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });

/** Installs a fake runner that answers from `answers` in turn (the last one repeats) and a recording clock. */
export function arrange(answers) {
  const calls = [];
  const pauses = [];
  const previousRunner = replaceRunner((command, args) => {
    calls.push([command, ...args]);
    return answers[Math.min(calls.length - 1, answers.length - 1)];
  });
  const previousPause = replacePause((ms) => pauses.push(ms));
  const restore = () => {
    replaceRunner(previousRunner);
    replacePause(previousPause);
  };
  return { calls, pauses, restore };
}
