import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldNamed, findCard, isClientRefusal, optionNamed, projectPath, readProject, readValue, textOf } from '../../gh-rest/cards.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const ISSUE = 7012;
const USERS_FIELDS = 'gh api --method GET users/example-owner/projectsV2/1/fields -F per_page=100';

function world(options = {}) {
  const github = fakeGitHub({ board: { [ISSUE]: 'In review' }, agents: { [ISSUE]: 'flutter' }, ...options });
  return { github, root: mainFolder().root };
}

test('the project is the user\'s and its fields name the Status options as text', () => {
  const { root } = world();

  const project = readProject(root);

  assert.equal(project.path, projectPath('users'));
  assert.deepEqual(optionNamed(fieldNamed(project, 'Status'), 'In review'), { id: 'OPTION In review', name: { raw: 'In review', html: 'In review' } });
  assert.equal(fieldNamed(project, 'Nothing'), undefined);
});

test('a project GitHub shows only under orgs is read there, and one it shows nowhere is null', () => {
  const { github, root } = world();
  github.projectsOn = 'orgs';
  assert.equal(readProject(root).path, projectPath('orgs'));

  github.projectsOn = null;
  assert.equal(readProject(root), null);
});

for (const [name, failure] of [['a limit', 'gh: API rate limit exceeded (HTTP 403)'], ['a server error', 'gh: Bad Gateway (HTTP 502)'], ['a refusal with no status', 'refused by the test']]) {
  test(`${name} on the fields is thrown and never taken for a project that is not there`, () => {
    const { root } = world({ restFailures: { [USERS_FIELDS]: [failure, failure, failure] } });

    assert.throws(() => readProject(root));
  });
}

test('only a client error that is not a limit counts as a refusal of the project', () => {
  assert.equal(isClientRefusal(new Error('gh api x failed:\ngh: Not Found (HTTP 404)')), true);
  assert.equal(isClientRefusal(new Error('gh api x failed:\ngh: API rate limit exceeded (HTTP 403)')), false);
  assert.equal(isClientRefusal(new Error('gh api x failed:\ngh: Bad Gateway (HTTP 502)')), false);
});

test('the card of an issue is the item of an issue with its number in the repository of the configuration, whatever the letter case', () => {
  const { github, root } = world();
  github.extraItems.push({ number: ISSUE, repository: 'other/repo' }, { number: 70120, repository: 'example-owner/example-project' });
  const project = readProject(root);

  assert.equal(findCard(root, project, ISSUE).id, 500000 + ISSUE);

  github.searchOmits.add(ISSUE);
  assert.equal(findCard(root, project, ISSUE), null);

  github.extraItems.push({ number: ISSUE, repository: 'EXAMPLE-OWNER/Example-Project' });
  assert.equal(findCard(root, project, ISSUE).node_id, 'EXTRA-2');
});

test('the value of a field is the text of the option the card holds, or null when it holds none', () => {
  const { github, root } = world();
  const project = readProject(root);

  assert.equal(readValue(root, project, 500000 + ISSUE, fieldNamed(project, 'Status')), 'In review');
  assert.equal(readValue(root, project, 500000 + ISSUE, fieldNamed(project, 'Test on')), null);
  assert.equal(github.cardReads, 2);
});

test('a name is the text of a string and the raw text of an object', () => {
  assert.equal(textOf('Status'), 'Status');
  assert.equal(textOf({ raw: 'Done', html: '<b>Done</b>' }), 'Done');
  assert.equal(textOf(null), '');
});
