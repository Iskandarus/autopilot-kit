import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unsentFile } from '../../../resources/command/unsent.mjs';
import { unsentWorld } from './support.mjs';

const CASES = [
  ['bash -euo pipefail .scratch/an.sh', '.scratch/an.sh'],
  ['sh -- .scratch/an.sh', '.scratch/an.sh'],
  ['python -X utf8 build/gen.py', 'build/gen.py'],
  ['node --require ./.scratch/e.env tools/gen.mjs', './.scratch/e.env'],
  ['node --env-file-if-exists .env tools/gen.mjs', null],
  ['node tools/gen.mjs --test .scratch/b.test.mjs', null],
  ['node tools/gen.mjs -e .scratch/an.sh', null],
  ['node -e 1 .scratch/an.sh', null],
  ['python -m pytest .scratch/b.test.mjs', null],
  ['bash -lc .scratch/an.sh', null],
  ['pytest .scratch/b.test.mjs', null],
  ['tsx watch .scratch/b.test.mjs', '.scratch/b.test.mjs'],
];

test('only the files a command reads before its own arguments are looked at', () => {
  const { root } = unsentWorld();
  const project = () => ({ root, secretFiles: [] });

  for (const [line, word] of CASES) assert.equal(unsentFile(line.split(' '), root, project)?.word ?? null, word, line);
});
