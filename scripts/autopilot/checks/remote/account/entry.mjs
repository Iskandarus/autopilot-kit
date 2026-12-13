// The entry of the machine's accounts file a project names in `remote.account`: read for each run in the cloud, refused with a line that names the field and never a value, and joined with the project's part to a complete section.

import { join } from 'node:path';
import { ConfigError, object, refuse } from '../../../config/fields.mjs';
import { readText } from '../../../resources/history/files.mjs';
import { resourcesDir } from '../../../resources/store.mjs';
import { ACCOUNT_KEYS, accountFields, capacityField } from '../section.mjs';

export const ACCOUNTS_FILE = 'cloud-accounts.json';
const THE_FILE = 'the file';
const BYTE_ORDER_MARK = /^\uFEFF/;

function fileText() {
  try {
    return readText(join(resourcesDir(), ACCOUNTS_FILE));
  } catch (error) {
    return refuse(THE_FILE, `could not be read (${error.code})`);
  }
}

function entries() {
  const text = fileText();
  if (text === null) refuse(THE_FILE, "is missing in the folder of the machine's shared files");
  try {
    return JSON.parse(text.replace(BYTE_ORDER_MARK, ''));
  } catch {
    return refuse(THE_FILE, 'is not valid JSON');
  }
}

function entryNamed(name) {
  const all = object(entries(), '');
  if (!Object.hasOwn(all, name)) refuse('it', `has no entry ${name}, which remote.account names`);
  const entry = object(all[name], name);
  if (Object.keys(entry).some((key) => !ACCOUNT_KEYS.includes(key))) refuse(name, `holds a field that is not one of ${ACCOUNT_KEYS.join(', ')}`);
  return entry;
}

/** The registry of the account in its region, as ECR names it. */
function registryOf({ executionRole, region }) {
  const [, partition, , , account] = executionRole.split(':');
  return `${account}.dkr.ecr.${region}.amazonaws.com${partition === 'aws-cn' ? '.cn' : ''}`;
}

/** The complete section of `remote`: itself, or for one that names an account its part with the entry of the machine's file. Answers `{ remote, fromFile }`, or `{ reason }` when the file or the entry is at fault. */
export function wholeSection(remote) {
  if (!remote.account) return { remote, fromFile: false };
  const { account: name, image, cpu, memory } = remote;
  try {
    const entry = entryNamed(name);
    const account = accountFields(entry, name);
    return { remote: { ...account, image: `${registryOf(account)}/${image}`, cpu, memory, ...capacityField(entry, name, cpu) }, fromFile: true };
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    return { reason: `${ACCOUNTS_FILE}: ${error.field} ${error.problem}.` };
  }
}
