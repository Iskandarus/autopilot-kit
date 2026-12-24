/** A folder as a transcript or the journal names it, in one form: forward slashes, no trailing one, lower case. */
export const normalFolder = (folder) => folder.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
