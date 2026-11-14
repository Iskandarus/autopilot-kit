import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const settings = JSON.parse(readFileSync(new URL('../../../../../scripts/autopilot/settings.json', import.meta.url), 'utf8'));

const githubWriteTools = [
  'mcp__github__merge_pull_request',
  'mcp__github__push_files',
  'mcp__github__create_or_update_file',
  'mcp__github__delete_file',
  'mcp__github__update_pull_request_branch',
];

test('TC-subissue-and-hide-comment-07 the relay deny list refuses the GitHub MCP tools that merge or write to a branch', () => {
  const deny = settings.permissions.deny;
  const allow = settings.permissions.allow ?? [];

  for (const tool of githubWriteTools) {
    assert.ok(deny.includes(tool), `${tool} is not in permissions.deny`);
    assert.ok(!allow.includes(tool), `${tool} is in permissions.allow`);
  }
  assert.ok(deny.includes('Bash(gh api *)'));
  assert.ok(deny.includes('Bash(gh pr merge*)'));
});
