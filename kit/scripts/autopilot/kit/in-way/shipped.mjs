// Which tag of the kit's source shipped the bytes of a file in an update's way, so that the file holds no work of the project.

import { compareReleases, parseRelease } from '../../newer-kit/release.mjs';
import { Refusal, lines } from '../git.mjs';
import { MANIFEST_FILE, pathProblem, readManifest, shippedAs } from '../manifest.mjs';
import { sameContent } from '../project.mjs';
import { blobsAt, fetchTags, sha256, sourceGit } from '../source.mjs';

const TAG_REF = /^([0-9a-f]+) refs\/tags\/(.+)$/s;
const NOT_ASKED = /[\0\r\n]/;

/** Releases from the newest to the oldest, then the tags that are none. */
function newestFirst(a, b) {
  const order = compareReleases(b.name, a.name);
  return order ?? Number(parseRelease(b.name) !== null) - Number(parseRelease(a.name) !== null);
}

/** Whether git can be asked for paths under the root of a manifest: a folder below the top with a plain name, or the top itself. */
const canAskUnder = (root) => root === '' || !(pathProblem(root.slice(0, -1)) || NOT_ASKED.test(root));

function manifestIn(bytes) {
  if (!bytes) return null;
  try {
    const manifest = readManifest(bytes);
    return canAskUnder(manifest.root) ? manifest : null;
  } catch (error) {
    if (error instanceof Refusal) return null;
    throw error;
  }
}

/** Every tag of the source that points to a commit with a valid manifest git can be asked by, newest first, as `{name, commit, manifest}`. */
function kitTags(bare) {
  const listed = lines(sourceGit(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/tags/'], { cwd: bare })).map((line) => TAG_REF.exec(line));
  const tags = listed.map(([, object, name]) => ({ name, commit: `${object}^{commit}` })).sort(newestFirst);
  const manifests = blobsAt(bare, tags.map(({ commit }) => `${commit}:${MANIFEST_FILE}`));
  return tags.map((tag, index) => ({ ...tag, manifest: manifestIn(manifests[index]) })).filter(({ manifest }) => manifest);
}

function shipsAsKitFile(manifest, path) {
  const { file, seed } = shippedAs(manifest, path);
  return file && !seed && !NOT_ASKED.test(path);
}

function tagsThatShipped(bare, files) {
  const pairs = kitTags(bare).flatMap(({ name, commit, manifest }) => files.filter(({ path }) => shipsAsKitFile(manifest, path)).map((file) => ({ ...file, tag: name, object: `${commit}:${manifest.root}${file.path}` })));
  const blobs = blobsAt(bare, pairs.map(({ object }) => object));
  const tagOf = new Map();
  pairs.forEach(({ path, bytes, tag }, index) => {
    if (!tagOf.has(path) && blobs[index] && sameContent(bytes, sha256(blobs[index]))) tagOf.set(path, tag);
  });
  return tagOf;
}

/** The newest tag of `source` that shipped the bytes of each of `files` at its path as a kit file, by path, or no tag at all and `notCompared`, the line that says why its tags could not be read. */
export function comparedWithTags(source, folder, files) {
  try {
    return { tagOf: tagsThatShipped(fetchTags(source, '*', folder), files), notCompared: null };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { tagOf: new Map(), notCompared: `not compared with the tags of ${source}: ${error.message.replace(/\s+/g, ' ')}` };
  }
}
