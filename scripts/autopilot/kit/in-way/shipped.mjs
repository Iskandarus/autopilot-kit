// Which tag of the kit's source shipped the bytes of a file in an update's way, so that the file holds no work of the project.

import { compareReleases, parseRelease } from '../../newer-kit/release.mjs';
import { Refusal, blobContent, lines, modesIn } from '../git.mjs';
import { MANIFEST_FILE, REGULAR_MODES, pathProblem, readManifest, shippedAs } from '../manifest.mjs';
import { sameContent } from '../project.mjs';
import { blobsAt, fetchTags, objectsAt, sha256, sourceGit } from '../source.mjs';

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

/** Where git finds `path` of the project in a tag: the name of its object, and the folder and the entry, as `modesIn` names it, that hold its mode. */
function placeIn({ commit, manifest }, path) {
  const inSource = `${manifest.root}${path}`;
  const folderEnds = inSource.lastIndexOf('/');
  return { object: `${commit}:${inSource}`, folder: `${commit}:${inSource.slice(0, Math.max(folderEnds, 0))}`, entry: Buffer.from(inSource.slice(folderEnds + 1)).toString('latin1') };
}

function tagsThatShipped(bare, files) {
  const pairs = kitTags(bare).flatMap((tag) => files.filter(({ path }) => shipsAsKitFile(tag.manifest, path)).map((file) => ({ ...file, tag: tag.name, ...placeIn(tag, file.path) })));
  const folders = [...new Set(pairs.map(({ folder }) => folder))];
  const objects = objectsAt(bare, [...folders, ...pairs.map(({ object }) => object)]);
  const modes = new Map(folders.map((folder, index) => [folder, modesIn(objects[index])]));
  const tagOf = new Map();
  pairs.forEach(({ path, bytes, tag, folder, entry }, index) => {
    const shipped = REGULAR_MODES.includes(modes.get(folder).get(entry)) ? blobContent(objects[folders.length + index]) : null;
    if (!tagOf.has(path) && shipped && sameContent(bytes, sha256(shipped))) tagOf.set(path, tag);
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
