// Tells whether a folder given on a command line is the main folder of the repository.

import { isAbsolute, resolve } from 'node:path';

const DRIVE_OR_ROOT = /^(?:[A-Za-z]:|\/)/;

/** The folder written with forward slashes, no repeated or trailing slash and in lower case, so spellings of one folder compare equal. */
export function plainFolder(folder) {
  const slashed = folder.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  return (slashed.length > 1 && slashed.endsWith('/') && !/^[A-Za-z]:\/$/.test(slashed) ? slashed.slice(0, -1) : slashed).toLowerCase();
}

const absolute = (folder, processFolder) => (DRIVE_OR_ROOT.test(folder) || isAbsolute(folder) ? folder : resolve(processFolder, folder));

/** True when `folder` (the process folder when missing) is `mainRoot`, whatever its slashes, trailing slash and letter case. */
export function isMainFolder(folder, mainRoot, processFolder) {
  return plainFolder(absolute(folder ?? processFolder, processFolder)) === plainFolder(mainRoot);
}
