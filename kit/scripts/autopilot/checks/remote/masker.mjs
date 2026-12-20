// What hides a secret, a signed URL and the names of an account in every text of a run.

const SIGNED_PARAMETER = /(X-Amz-(?:Credential|Signature|Security-Token)=)[^&\s"']+/gi;
const HIDDEN = '<hidden>';
const REASON_LENGTH = 300;
const CUT_PLACEHOLDER = /<[a-z]*$/i;

const cutLine = (text) => String(text).split('\n').at(-1).slice(0, REASON_LENGTH);

/** Hides every string passed to `hide`, every signed parameter of a URL and what `hideNames` hides in the texts it cleans; `cut(text)` is the last line of a text as a reason takes it, with the names hidden before the cut, so no part of one is left. */
export function masker(hideNames = null) {
  const hidden = [];
  const clean = (text) => {
    const plain = hidden.reduce((value, secret) => value.split(secret).join(HIDDEN), String(text)).replace(SIGNED_PARAMETER, `$1${HIDDEN}`);
    return hideNames ? hideNames(plain) : plain;
  };
  const cleanCut = (text) => {
    const line = clean(String(text).split('\n').at(-1));
    return line.length > REASON_LENGTH ? line.slice(0, REASON_LENGTH).replace(CUT_PLACEHOLDER, '') : line;
  };
  return {
    hide(secret) {
      if (secret) hidden.push(secret);
    },
    clean,
    cut: hideNames ? cleanCut : cutLine,
  };
}
