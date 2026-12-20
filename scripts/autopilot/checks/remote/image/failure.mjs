// The ways the entrypoint of a check image itself fails, each with the exit code of its container.

export const CODES = { download: 120, unpack: 121, folder: 122, before: 123, limit: 124, contract: 125, command: 127 };

/** A failure of the entrypoint, not of the command: `why` names its code in CODES. */
export class Failure extends Error {
  constructor(why, message) {
    super(message);
    this.code = CODES[why];
  }
}

/** The short name of an error, never its message, which can hold the archive's URL. */
export const nameOf = (error) => error?.cause?.code ?? error?.code ?? error?.name ?? 'unknown';
