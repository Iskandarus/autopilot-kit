import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { mcpConfig } from '../../../host/mcp.mjs';

const BOTH = JSON.stringify({ mcpServers: { roadmap: { type: 'http', url: 'http://x/mcp' }, design: { command: 'design-server' } } });

test('TC-relay-mcp-servers-01 a .mcp.json with the roadmap server is the file a session gets, with no problem', () => {
  const { root } = mainFolder();
  writeFileSync(join(root, '.mcp.json'), BOTH);

  assert.deepEqual(mcpConfig(root), { file: join(root, '.mcp.json'), problem: null });
});

test('TC-relay-mcp-servers-02 without a .mcp.json no file is given and the problem is .mcp.json is missing', () => {
  assert.deepEqual(mcpConfig(mainFolder().root), { file: null, problem: '.mcp.json is missing' });
});

for (const [text, problem] of [['{', '.mcp.json is not valid JSON'], ['{"mcpServers":{"figma":{}}}', '.mcp.json has no roadmap server']]) {
  test(`TC-relay-mcp-servers-03 a .mcp.json of ${text} gives no file and says ${problem}`, () => {
    const { root } = mainFolder();
    writeFileSync(join(root, '.mcp.json'), text);

    assert.deepEqual(mcpConfig(root), { file: null, problem });
  });
}

test('TC-relay-mcp-servers-04 the measurement note exists and holds the before and the after figure', () => {
  const root = new URL('../../../../../../', import.meta.url);
  const note = new URL('docs/measurements/relay-mcp-servers.md', root);

  assert.equal(existsSync(note), true);
  const text = readFileSync(note, 'utf8');
  assert.ok(text.includes('55415'));
  assert.ok(text.includes('36702'));
});
