// What hides a secret, a signed URL and the names of an account in every text of a run.

const SIGNED_PARAMETER = /(X-Amz-(?:Credential|Signature|Security-Token)=)[^&\s"']+/gi;
export const HIDDEN = '<hidden>';
const REASON_LENGTH = 300;
const CUT_PLACEHOLDER = /<[a-z]*$/i;

const exactly = (line) => line.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** What finds `secret` in a text whatever line ends it came back with. */
const patternOf = (secret) => new RegExp(secret.split(/\r?\n/).map(exactly).join('\\r?\\n'), 'g');

/** Hides every string passed to `hide`, the spaces and line ends around it aside and the longest first, in the texts it cleans and nothing else; a text it cleaned is not changed by a second cleaning. */
export function secretHider() {
  const hidden = [];
  const outsideHidden = (text, pattern) => text.split(HIDDEN).map((part) => part.replace(pattern, HIDDEN)).join(HIDDEN);
  return {
    hide(secret) {
      const own = String(secret ?? '').trim();
      if (!own) return;
      hidden.push({ length: own.length, pattern: patternOf(own) });
      hidden.sort((one, other) => other.length - one.length);
    },
    clean: (text) => hidden.reduce((value, { pattern }) => outsideHidden(value, pattern), String(text)),
  };
}

/** Hides every string passed to `hide` as `secretHider` does, every signed parameter of a URL and what `hideNames` hides in the texts it cleans; `cut(text)` is the last line of a text as a reason takes it, all of it hidden before the cut, so no part of a secret or a name is left. */
export function masker(hideNames = null) {
  const secrets = secretHider();
  const clean = (text) => {
    const plain = secrets.clean(text).replace(SIGNED_PARAMETER, `$1${HIDDEN}`);
    return hideNames ? hideNames(plain) : plain;
  };
  const cut = (text) => {
    const line = clean(text).trimEnd().split('\n').at(-1);
    return line.length > REASON_LENGTH ? line.slice(0, REASON_LENGTH).replace(CUT_PLACEHOLDER, '') : line;
  };
  return { hide: secrets.hide, clean, cut };
}
