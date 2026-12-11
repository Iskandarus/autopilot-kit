// A folder with a stand-in gh for a step run as a child process, and a git repository for it to work in, so no step touches the real GitHub or the real main folder.
// The repository gets this project's autopilot.config.json unless `config` gives other text or null; FAKE_GH_LOG names a file where gh writes each call, and `fakeGh` replaces the script that answers.

import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const OWN_CONFIG = readFileSync(new URL('../../../../autopilot.config.json', import.meta.url), 'utf8');

const FAKE_GH = `import { appendFileSync } from 'node:fs';
const [first, second] = process.argv.slice(2);
if (process.env.FAKE_GH_LOG) appendFileSync(process.env.FAKE_GH_LOG, process.argv.slice(2).join(' ') + '\\n');
if (first === 'api' && second === 'rate_limit') {
  if (process.env.FAKE_RATE_LIMIT === undefined) process.exit(1);
  console.log(process.env.FAKE_RATE_LIMIT);
} else if (first === 'api' && process.argv.some((arg) => /\\/issues\\/\\d+\\/comments$/.test(arg))) {
  console.log('[]');
} else if (first === 'api' && /\\/issues\\/\\d+$/.test(second)) {
  console.log(JSON.stringify({ html_url: 'https://github.com/owner/repo/issues/1', title: 'Task', state: 'open', labels: [], body: '' }));
} else {
  console.log(JSON.stringify({ url: 'https://github.com/owner/repo/issues/1', title: 'Task', comments: [], state: 'OPEN', labels: [], body: '' }));
}
`;

export function childEnvironment(extra = {}, { config = OWN_CONFIG, fakeGh = FAKE_GH } = {}) {
  const shims = mkdtempSync(join(tmpdir(), 'autopilot-shim-'));
  writeFileSync(join(shims, 'fake-gh.mjs'), fakeGh);
  if (process.platform === 'win32') {
    writeFileSync(join(shims, 'gh.cmd'), `@"${process.execPath}" "%~dp0fake-gh.mjs" %*\r\n`);
  } else {
    writeFileSync(join(shims, 'gh'), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake-gh.mjs" "$@"\n`);
    chmodSync(join(shims, 'gh'), 0o755);
  }
  const repo = join(mkdtempSync(join(tmpdir(), 'autopilot-child-')), 'main');
  mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: repo });
  if (config !== null) writeFileSync(join(repo, 'autopilot.config.json'), config);
  return { cwd: repo, env: { ...process.env, PATH: `${shims}${delimiter}${process.env.PATH}`, ...extra } };
}
