// The texts of the guard's denials and the two ways a judgement ends early: a call refused, or input the guard cannot read.

export const INPUT_UNREADABLE = 'Read-only: the hook input could not be read, so the call is refused.';
export const COMMAND_UNREADABLE = 'Read-only: the command could not be read, so it is refused.';
export const ARGUMENTS_UNREADABLE = 'Read-only: the arguments of the guard could not be read, so the call is refused.';

/** A shell command the guard cannot read. */
export class Unreadable extends Error {}

/** A call that writes outside the open folders; `sentence` says what and is completed by the open folders. */
export class Refused extends Error {
  constructor(sentence) {
    super(sentence);
    this.sentence = sentence;
  }
}

export const fileTool = (tool, target) => `${tool} to ${target} is refused.`;

export const redirect = (target) => `the redirect to ${target} is refused.`;

export const writes = (command, target) => `${command} writes ${target}, which is refused.`;

export const refused = (command, why) => `${command} ${why}, so it is refused.`;

/** The full reason of a denial: the sentence and the folders open to writes. */
export function reason(sentence, shownFolders) {
  const open = shownFolders.length === 0 ? 'No folder is open to writes.' : `Writes are open only under ${shownFolders.join(', ')}.`;
  return `Read-only: ${sentence} ${open}`;
}
