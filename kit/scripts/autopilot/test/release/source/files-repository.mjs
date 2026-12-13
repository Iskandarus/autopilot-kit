import { TEMP } from '../../support/temp.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const GIT_CONFIG = ['-c', 'core.autocrlf=false'];
const EXECUTABLE_BITS = 0o111;

const filesUnder = (root) => readdirSync(root, { recursive: true }).map((path) => path.replaceAll('\\', '/')).filter((path) => statSync(join(root, path)).isFile()).sort();

function streamOf(root) {
  const parts = [];
  const files = filesUnder(root);
  files.forEach((path, index) => {
    const bytes = readFileSync(join(root, path));
    parts.push(Buffer.from(`blob\nmark :${index + 1}\ndata ${bytes.length}\n`), bytes, Buffer.from('\n'));
  });
  const message = 'the files of the kit';
  parts.push(Buffer.from(`commit refs/heads/main\ncommitter t <t@t> 0 +0000\ndata ${message.length}\n${message}\n`));
  files.forEach((path, index) => parts.push(Buffer.from(`M ${statSync(join(root, path)).mode & EXECUTABLE_BITS ? '100755' : '100644'} :${index + 1} ${path}\n`)));
  return Buffer.concat(parts);
}

/** A bare git repository whose one commit holds the files of `root`, written as one pack by `git fast-import`. */
export function repositoryOfFiles(root) {
  const bare = join(mkdtempSync(join(TEMP, 'kit-files-')), 'files.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  execFileSync('git', [...GIT_CONFIG, 'fast-import', '--quiet'], { cwd: bare, input: streamOf(root), maxBuffer: 64 * 1024 * 1024 });
  return bare;
}
