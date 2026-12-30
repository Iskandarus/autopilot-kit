// Who may write the text the autopilot acts on: the repository's people by their association, and the account gh is signed in with, which posts the owner's notes and answers.

import { restRead } from '../gh-rest/rest.mjs';

export const TRUSTED_ASSOCIATIONS = ['OWNER', 'MEMBER', 'COLLABORATOR'];
export const RELEASE_LABEL = 'owner-released';

/** True when the owner's label releases an issue of an author outside the repository's people. */
export const isReleased = (labels) => labels.includes(RELEASE_LABEL);

const lastLine = (error) => error.message.trim().split('\n').at(-1).slice(0, 300);

/** A judge of authors for one step: `trusts({author, association})`, reading the signed-in login once, with `readLogin` when a caller shares its own, on the first author the association does not trust, and `warning()` when that read failed. */
export function authorJudge(root, readLogin = () => restRead(root, 'user').login) {
  let signedIn;
  let refusal = null;
  function login() {
    if (signedIn !== undefined) return signedIn;
    try {
      signedIn = String(readLogin() ?? '').toLowerCase() || null;
    } catch (error) {
      signedIn = null;
      refusal = error;
    }
    return signedIn;
  }
  return {
    trusts: ({ author, association }) => TRUSTED_ASSOCIATIONS.includes(association) || (typeof author === 'string' && author !== '' && author.toLowerCase() === login()),
    warning: () => (refusal ? `The signed-in account could not be read, so only the associations ${TRUSTED_ASSOCIATIONS.join(', ')} are trusted and every other author is held: ${lastLine(refusal)}` : null),
  };
}

/** `{author, association}` of a REST issue or comment, null where GitHub names none. */
export const authorOf = (item) => ({ author: item.user?.login ?? null, association: item.author_association ?? null });
