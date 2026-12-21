import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { providers } from '../../checks/remote/providers.mjs';
import { real, tree } from './support.mjs';

const FOLDER = '.claude/skills/autopilot/references/clouds/';

test('TC-kit-profile-05 the clouds of checks.runOn are the pages of references/clouds, as many as the providers, each with its section and its title', () => {
  const { clouds } = real().settings.find((setting) => setting.field === 'checks.runOn');
  const pages = readdirSync(join(tree.root, tree.manifest.root, FOLDER)).sort();

  assert.deepEqual(pages, ['aws.md', 'command.md', 'ssh.md']);
  assert.deepEqual(clouds.map((cloud) => cloud.file).sort(), pages.map((page) => `${FOLDER}${page}`));
  assert.equal(clouds.length, providers.size);
  for (const { name, file, section } of clouds) {
    const lines = tree.read(file).split(/\r?\n/);
    assert.equal(section, 'What the owner sets up');
    assert.ok(lines.includes(`## ${section}`), file);
    assert.equal(lines.find((line) => line.startsWith('# ')), `# ${name}`, file);
  }
});
