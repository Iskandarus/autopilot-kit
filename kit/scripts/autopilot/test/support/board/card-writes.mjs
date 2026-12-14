// The one pattern that knows a write to a card of the board in either form: gh project item-edit, or a PATCH of a project item through REST.

const WRITE = /^gh (?:project item-edit |api --method PATCH (?:users|orgs)\/\S+\/projectsV2\/\d+\/items\/\d+ )/;
export const REST_CARD_WRITE = 'gh api --method PATCH users/example-owner/projectsV2/1/items/';

/** True when the command line writes a field of a card. */
export const isCardWrite = (line) => WRITE.test(line);

/** The command lines that write a field of a card. */
export const cardWrites = (commands) => commands.filter(isCardWrite);

