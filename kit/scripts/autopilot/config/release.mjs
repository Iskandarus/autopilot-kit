// The optional `release` section of the project's configuration: whether the Lead tells the owner a release number, whether it asks before releasing, and how the project releases.

import { flag, object, text } from './fields.mjs';

/** `{tellNumber, askBeforeRelease, way}` with `way` null when the project names none. */
export function releaseSection(value = {}) {
  object(value, 'release', ['tellNumber', 'askBeforeRelease', 'way']);
  return {
    tellNumber: value.tellNumber === undefined ? true : flag(value.tellNumber, 'release.tellNumber'),
    askBeforeRelease: value.askBeforeRelease === undefined ? true : flag(value.askBeforeRelease, 'release.askBeforeRelease'),
    way: value.way === undefined ? null : text(value.way, 'release.way'),
  };
}
