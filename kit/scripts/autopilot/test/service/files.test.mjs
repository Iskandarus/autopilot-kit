import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { connect } from '../../service/api.mjs';
import { fakeService } from '../support/fake-service.mjs';

const folder = mkdtempSync(join(tmpdir(), 'autopilot-files-'));
let service;

afterEach(() => service?.close());

function fileOf(name, content) {
  const path = join(folder, name);
  writeFileSync(path, content);
  return path;
}

async function start(options = {}) {
  service = await fakeService(options);
  return connect({ url: service.url, token: service.token });
}

test('sendFile streams the file with its name and caption, its length declared', async () => {
  const api = await start({ fileLimit: 8 << 20 });
  const content = randomBytes(3 << 20);

  assert.equal(await api.sendFile(fileOf('app-release.apk', content), 'Release 1.4'), 'sent');

  const [sent] = service.state.files;
  assert.equal(sent.name, 'app-release.apk');
  assert.equal(sent.caption, 'Release 1.4');
  assert.ok(sent.content.equals(content));
  assert.equal(sent.chunked, false);
  assert.ok(sent.contentLength > content.length);
});

test('the caption is optional', async () => {
  const api = await start();

  assert.equal(await api.sendFile(fileOf('screen.png', 'png')), 'sent');
  assert.equal(service.state.files[0].caption, null);
});

test('a service without the files route is not a failure, and nothing is sent', async () => {
  const api = await start({ filesRoute: false });

  assert.equal(await api.sendFile(fileOf('app.apk', 'apk'), 'Release'), 'missing');
  assert.deepEqual(service.state.files, []);
});

test('a file over the limit the service tells is refused before it is sent', async () => {
  const api = await start({ fileLimit: 10 });

  await assert.rejects(api.sendFile(fileOf('big.apk', 'x'.repeat(11))), { status: 413, message: /big\.apk is 11 bytes, over the 10/ });
  assert.deepEqual(service.state.files, []);
});

test('a file Telegram refuses is a failure with the reason', async () => {
  const api = await start();
  service.state.refused.add('file');

  await assert.rejects(api.sendFile(fileOf('app.apk', 'apk')), { status: 502, message: /Telegram did not take the file/ });
});

test('a file that is not there fails before the service is asked', async () => {
  const api = await start();

  await assert.rejects(api.sendFile(join(folder, 'absent.apk')), { code: 'ENOENT' });
  assert.deepEqual(service.state.files, []);
});
