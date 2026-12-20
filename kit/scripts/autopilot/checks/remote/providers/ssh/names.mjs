// What the host of a section gives a run: its machine in the queue, the way it is hidden in a text when it came from the machine's file, and its name in place of the address ssh found behind it.

const HIDDEN = '<host>';
const escaped = (name) => name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** The host with no user before it. */
const bareHost = (host) => host.split('@').at(-1);

/** The name of the machine a section sends its runs to, one for every user of the server. */
export const machineOf = ({ host }) => `ssh/${bareHost(host).toLowerCase()}`;

/** What hides the host of the complete section in a text, where it stands as a word of its own. */
export function hostHider({ host }) {
  const names = [...new Set([host, bareHost(host)])].map((name) => new RegExp(`(?<![A-Za-z0-9])${escaped(name)}(?![A-Za-z0-9])`, 'gi'));
  return (text) => names.reduce((value, name) => value.replace(name, HIDDEN), text);
}

const ADDRESSES = [
  /(connect to host )\S+(?= port )/gi,
  /(resolve hostname )\S+(?=:)/gi,
  /(connection to )\S+(?= (?:port|closed|timed))/gi,
  /((?:closed by|reset by|disconnected from|disconnect from) (?:[\w ]+ )??)\S+(?= port \d)/gi,
  /(negotiate with )\S+(?= port \d)/gi,
  /((?:^|[\s@]))[^\s@]*[.:][^\s@]*[^\s@.:,](?= port \d)/gi,
  /(timeout, server )\S+/gi,
  /((?:^|\s|@))[^\s@]+(?=: Permission denied \()/gi,
];

/** A line of ssh with the name of `host` in place of the address its configuration has behind it. */
export const withHostName = (line, host) => ADDRESSES.reduce((value, address) => value.replace(address, (_, before) => `${before}${bareHost(host)}`), line);
