// The card world and the owner paths world of the plan step on a service that takes files: the step called with a Russian file and its judgement, and the page the bot got read back as folded blocks and as text.

import { cardWorld, fileOf, judgedFile, russianText } from '../card/support.mjs';
import { russianFor } from '../chat/support.mjs';
import { SOURCE } from '../notices/support.mjs';
import { MAY_AGREE, SVC, pathsWorld } from '../paths/support.mjs';
import { PARENT } from '../support.mjs';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

export const F = () => russianText(SOURCE);

const called = (world, plan) => ({
  ...world,
  /** The answer of the `way` with the Russian file `given` and the file `judged`, a judgement that found it the same unless named. */
  send: (way, given = F(), judged = judgedFile(given)) => plan(String(PARENT), way, '--ru-file', fileOf(given), '--judged', judged),
  files: () => world.service.state.files.map(({ name, caption, content }) => ({ name, caption, html: content.toString('utf8') })),
});

export async function pageWorld(options) {
  const world = await cardWorld({ takesFiles: true, ...options });
  return called({ ...world, close: () => world.service.close() }, world.plan);
}

/** The world whose tasks name owner paths, `kit/svc/` among them as a security path, with nothing agreed yet. */
export async function pagePathsWorld(options) {
  const world = await pathsWorld({ takesFiles: true, agreed: false, setting: MAY_AGREE, line: SVC, ...options });
  return called({ ...world, posted: world.records }, world.plan);
}

/** A complete Russian file whose tasks name `ownerPaths`, `{<number>: [<entry>]}`. */
export const withPaths = (ownerPaths, more) => russianFor({ ...SOURCE, ownerPaths }, more);

const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' };

export const flat = (value) => value.replace(/\s+/g, ' ').trim();

/** The text a reader sees of `html`, tags read as spaces but for `code`, white space as one space. */
export const textOf = (html) => flat(html.replace(/<\/?code>/g, '').replace(/<[^>]*>/g, ' ').replace(/&(?:lt|gt|quot|apos|amp);/g, (entity) => ENTITIES[entity]));

export const bodyOf = (html) => /<body>([\s\S]*)<\/body>/.exec(html)[1];

/** The folded blocks of the page, each its `summary` and what is `inside`, as HTML. */
export const foldedIn = (html) => [...html.matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(([, summary, inside]) => ({ summary, inside }));

/** The HTML of the marked block, or null. */
export const markedIn = (html) => /<div class="note">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? null;

export const itemsIn = (html) => [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, item]) => textOf(item));

export const linesIn = (html) => [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(([, line]) => textOf(line));

export const inTemp = () => readdirSync(tmpdir()).sort();
