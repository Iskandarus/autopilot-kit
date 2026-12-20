// A second provider for the tests of the contract, held in memory: put into the registry for a test and taken out after it, it answers each run from a script and keeps what it was given and asked.

import { text } from '../../../../config/fields.mjs';
import { providers } from '../../../../checks/remote/providers.mjs';
import { placeSize } from '../../../../resources/cloud/rules.mjs';
import { readState } from '../../../resources/support.mjs';

export const FAKE_PLACE = 'cloud:fake/one';

/** The section that goes to the fake provider, with the size of one run of 4 vCPU. */
export const FAKE = { provider: 'fake', host: 'box', cpu: 4096, memory: 8192 };

const isWhole = (value) => Number.isInteger(value) && value > 0;
const whole = 'must be a whole number above 0';

const startsOne = ({ starting, started }) => {
  starting();
  started('box-7');
};

/** Puts `provider` as `fake` before the kit's own, so a field it shares with one of them is told as its own. */
function putFirst(provider) {
  const own = [...providers].filter(([name]) => name !== 'fake');
  providers.clear();
  for (const [name, value] of [['fake', provider], ...own]) providers.set(name, value);
}

/** Puts the provider `fake` into the registry: `calls` names every call in order, `given` holds what each run got, and `places` the machine's places in `dir` as each `run()` began. `fault`, `run` and `end` are the answers, each a value or a function, and `start` marks the place before `run` answers. */
export function fakeProvider({ fault = null, run = { exitCode: 0, lines: ['12 passed'], readable: true }, end = [], start = startsOne, dir = () => process.env.AUTOPILOT_RESOURCES_DIR } = {}) {
  const seen = { calls: [], given: [], places: [], endedWith: [] };
  const answer = (value, ...args) => (typeof value === 'function' ? value(...args) : value);
  const open = (given) => {
    seen.given.push(given);
    return {
      fault() {
        seen.calls.push('fault');
        return answer(fault, given);
      },
      async run() {
        seen.calls.push('run');
        seen.places.push(readState(dir()));
        start(given);
        return answer(run, given);
      },
      async end(result) {
        seen.calls.push('end');
        seen.endedWith.push(result);
        return answer(end, given);
      },
    };
  };
  putFirst({
    accountKeys: ['host'],
    accountFields: ({ host }, at) => ({ host: text(host, `${at}.host`) }),
    imageField: ({ image }) => (image === undefined ? {} : { image: text(image, 'remote.image') }),
    fullImage: (account, image) => image,
    sizes: { isCpu: isWhole, isMemory: isWhole, cpuProblem: whole, memoryProblem: whole },
    place: (remote) => ({ machine: 'fake/one', ...placeSize(remote) }),
    hidesNames: ({ host }) => (value) => value.split(host).join('<host>'),
    lostStart: (startedBy) => `the box of ${startedBy}`,
    open,
  });
  return seen;
}

export const removeFake = () => providers.delete('fake');
