import { mainFolder } from '../support/sandbox.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';

export const SOURCE = 'https://example.test/kit.git';
export const CACHE = (stateDir) => join(stateDir, 'kit-release.json');
export const HOUR = 60 * 60 * 1000;

export const listing = (...tags) => tags.map((tag, index) => `${String(index + 1).repeat(40)}\trefs/tags/${tag}\n`).join('');

export function writeLock(root, content = {}) {
  const { source = SOURCE, tag = 'v6', commit = 'a'.repeat(40) } = content;
  writeFileSync(join(root, 'autopilot-kit.lock.json'), typeof content === 'string' ? content : JSON.stringify({ source, tag, commit, files: {} }));
}

export function writeCache(stateDir, cache) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(CACHE(stateDir), typeof cache === 'string' ? cache : JSON.stringify(cache));
}

export async function project({ lock = {}, remote = null, relay = null, github = {} } = {}) {
  const service = await fakeService();
  const folder = mainFolder();
  if (lock !== null) writeLock(folder.root, lock);
  const hub = fakeGitHub({ lsRemote: remote, ...github });
  const context = { ...folder, relay, service: connect({ url: service.url, token: service.token }) };
  return { ...folder, service, hub, start: () => steps.start(context), notices: () => service.state.notices.map((notice) => notice.text), calls: () => hub.lsRemoteCalls };
}
