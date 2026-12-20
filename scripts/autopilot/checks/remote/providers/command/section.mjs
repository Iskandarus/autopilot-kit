// What the configuration holds of a script of the project's own: the words that start it, an image it may use, any whole size, and what of an entry of the machine's file is hidden in a text.

import { list, text } from '../../../../config/fields.mjs';

export const ACCOUNT_KEYS = ['run'];

const IMAGE = /^\S+$/;
const SHORTEST_NAME = 6;

const isWhole = (value) => Number.isInteger(value) && value > 0;
const WHOLE_PROBLEM = 'must be a whole number above 0';

export const SIZES = { isCpu: isWhole, isMemory: isWhole, cpuProblem: WHOLE_PROBLEM, memoryProblem: WHOLE_PROBLEM };

/** The words that start the script, refused as a field of `at`. */
export const accountFields = ({ run }, at) => ({ run: list(run, `${at}.run`, (word, field) => text(word, field)) });

/** The image as `{ image }`, or nothing when the script needs none. */
export const imageField = ({ image }) => (image === undefined ? {} : { image: text(image, 'remote.image', IMAGE) });

const exactly = (word) => word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/\/|\\\\/g, String.raw`[\\/]{1,2}`);

/** The part of a word of `run` that can name something of the user's: a value, but not an option's name nor a program found on the PATH. */
function valueOf(word, index) {
  if (index === 0) return /[\\/]/.test(word) ? word : '';
  return /^-/.test(word) ? word.split('=').slice(1).join('=') : word;
}

/** What hides the values among the words of `run` in a text, each as `<run>`; one under 6 characters, which any text may hold, stays. */
export function namesHider({ run }) {
  const values = run.map(valueOf).filter((value) => value.length >= SHORTEST_NAME).sort((one, other) => other.length - one.length);
  const patterns = values.map((value) => new RegExp(String.raw`(?<![\w-])${exactly(value)}(?![\w-])`, 'gi'));
  return (value) => patterns.reduce((rest, pattern) => rest.replace(pattern, '<run>'), value);
}
