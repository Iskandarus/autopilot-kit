import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeFiles } from '../../../config/support.mjs';
import { KIT_V1, MANIFEST_V1, kit, kitSource, read, tagCrafted } from '../../support.mjs';
import { GATES, NEXT, installedProject, linesOf } from '../fixture.mjs';

const GATES_V6 = 'export const gates = 6;\n';
const NEXT_V6 = 'export const next = 6;\n';

function sourceWith(...tags) {
  const source = kitSource();
  tagCrafted(source.bare, 'v6', [{ path: GATES, text: GATES_V6 }, { path: NEXT, text: NEXT_V6 }]);
  for (const { tag, entries } of tags) tagCrafted(source.bare, tag, entries);
  return source;
}

const manifestWithRoot = (root) => [{ path: 'autopilot-kit.json', text: JSON.stringify({ ...MANIFEST_V1, root }) }];

const passedOver = [
  { name: 'a manifest whose root is ./', tag: 'v5.6', entries: manifestWithRoot('./') },
  { name: 'a manifest whose root holds a line break', tag: 'v5.6', entries: manifestWithRoot('a\nb/') },
  { name: 'a line separator in its name', tag: 'a\u2028b', entries: [{ path: GATES, text: GATES_V6 }] },
];

for (const { name, tag, entries } of passedOver) {
  test(`the other tags are compared beside a tag with ${name}`, () => {
    const root = installedProject(sourceWith({ tag, entries }), {}, 'v2');
    writeFiles(root, { [GATES]: KIT_V1[GATES] });

    const update = kit(root, 'update', '--ref', 'v6');

    assert.equal(update.code, 0, `${update.stdout}${update.stderr}`);
    assert.equal(read(root, GATES), GATES_V6);
    assert.ok(linesOf(update.stdout).includes(`replaced ${GATES} (equals what v1 shipped)`), update.stdout);
  });
}
