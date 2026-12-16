// Names the open milestones whose issues are all closed, once for each count of their closed issues, from one REST list and a small file of the state folder.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config/active.mjs';
import { restPages } from '../gh-rest/rest.mjs';
import { refusalLine } from '../parallel/links/parents-done.mjs';

const FILE = 'release-ready.json';

const isReady = ({ open_issues: open, closed_issues: closed }) => open === 0 && closed > 0;

function named(stateDir) {
  try {
    const found = JSON.parse(readFileSync(join(stateDir, FILE), 'utf8'));
    return found && typeof found === 'object' && !Array.isArray(found) ? found : {};
  } catch {
    return {};
  }
}

function record(stateDir, entries) {
  try {
    mkdirSync(stateDir, { recursive: true });
    const path = join(stateDir, FILE);
    const next = { ...named(stateDir), ...Object.fromEntries(entries.map(({ number, issues }) => [number, issues])) };
    writeFileSync(`${path}.tmp`, `${JSON.stringify(next)}\n`);
    renameSync(`${path}.tmp`, path);
  } catch {
    return;
  }
}

/** `{releaseReady: [{number, title, url, issues, ask, way}]}` for the milestones not named yet at their count, `{releaseReadyNotRead}` when the read fails, else `{}`. */
export function releaseReady({ root, stateDir }) {
  try {
    const known = named(stateDir);
    const { askBeforeRelease: ask, way } = config().release;
    const entries = restPages(root, 'repos/{owner}/{repo}/milestones', { state: 'open' })
      .filter(isReady)
      .filter(({ number, closed_issues: closed }) => known[number] !== closed)
      .map(({ number, title, html_url: url, closed_issues: issues }) => ({ number, title, url, issues, ask, way }));
    if (entries.length === 0) return {};
    record(stateDir, entries);
    return { releaseReady: entries };
  } catch (error) {
    return { releaseReadyNotRead: refusalLine(error) };
  }
}
