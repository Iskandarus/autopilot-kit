import assert from 'node:assert/strict';
import { test } from 'node:test';
import { refusedBy } from './rules.mjs';

const refuses = (entry, command) => refusedBy([entry], command).length === 1;

test('TC-deny-colon-push-04 what stands before a trailing :* is taken letter for letter', () => {
  assert.equal(refuses('Bash(git push * :*)', 'git push origin :ops/x'), false);
  assert.equal(refuses('Bash(npm *run:*)', 'npm x run'), false);
  assert.equal(refuses('Bash(npm run:*)', 'npm run build'), true);
  assert.equal(refuses('Bash(npm run:*)', 'npm test'), false);
});

test('a trailing :* ends the prefix at a whole word, as Claude Code answered for echo', () => {
  assert.equal(refuses('Bash(echo ab:*)', 'echo ab'), true);
  assert.equal(refuses('Bash(echo ab:*)', 'echo ab c'), true);
  assert.equal(refuses('Bash(echo ab:*)', 'echo abc'), false);
  assert.equal(refuses('Bash(echo * :*)', 'echo * :b'), false);
});

test('a * before a trailing :** is any text, as Claude Code answered for echo', () => {
  for (const command of ['echo a :b', 'echo a :refs/heads/b', 'echo a :', 'echo  a  :b']) assert.equal(refuses('Bash(echo * :**)', command), true, command);
  assert.equal(refuses('Bash(echo * :**)', 'echo a b:b'), false);
});

test('TC-denies-behind-a-prefix-03 a rule refuses a command as it stands or without the variables in front of it', () => {
  for (const command of ['A=b echo a', 'A=b B=c echo a', 'A="b c" echo a', "A='b c' echo a", 'A= echo a', 'A=b  echo a']) assert.equal(refuses('Bash(echo a*)', command), true, command);
  assert.equal(refuses('Bash(echo a:*)', 'A=b echo a c'), true);
  assert.equal(refuses('Bash(*SECRET*)', 'SECRET=1 echo a'), true);
  for (const command of ['echo x A=b echo a', 'env A=b echo a']) assert.equal(refuses('Bash(echo a*)', command), false, command);
});

test('a variable whose value is not plain text stays in front of the command', () => {
  for (const command of ['A=$(echo echo a)', 'A=`b echo a`', 'A="$(b " echo a")"', 'A=$B echo a']) assert.equal(refuses('Bash(echo a*)', command), false, command);
  assert.equal(refuses('Bash(echo a*)', "A='$B' echo a"), true);
});
