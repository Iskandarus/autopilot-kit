// A script of the user's own as a provider of the contract: it runs the container in any cloud, and the kit believes only the lines its wrapper prints around the command, never the script's exit code.

import { placeSize } from '../../../../resources/cloud/rules.mjs';
import { openRun } from './run.mjs';
import { ACCOUNT_KEYS, SIZES, accountFields, imageField, namesHider } from './section.mjs';

export const command = {
  accountKeys: ACCOUNT_KEYS,
  accountFields,
  imageField,
  fullImage: (account, image) => image,
  sizes: SIZES,
  proof: true,
  place: (remote, { project, account }) => ({ machine: `command/${account ?? project}`, ...placeSize(remote) }),
  hidesNames: namesHider,
  lostStart: (startedBy) => `a run of ${startedBy}`,
  open: openRun,
};
