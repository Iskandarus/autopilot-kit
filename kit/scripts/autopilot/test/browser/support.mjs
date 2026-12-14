// The browser project the browser tests run in: the sandbox configuration with a browser device check, a browser tester and a role for the testers' repositories.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useConfig } from '../../config/active.mjs';
import { loadConfig } from '../../config/load.mjs';
import { sandboxConfig, writeConfig } from '../config/support.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { withService } from '../support/fake-service.mjs';
import { mainFolder } from '../support/sandbox.mjs';
import { testerRepos } from '../testing/support.mjs';

export const BROWSER_URL = 'http://localhost:5173';
export const DEV_SERVER = { name: 'Dev server', missing: 'node_modules', folder: '.', run: ['npm', 'ci'] };

export function browserConfig() {
  return {
    ...sandboxConfig(),
    roles: { flutter: { folders: ['app/'], description: 'Works in app/' } },
    agents: { 'qa-browser': 'Tests in the browser' },
    testers: { browser: { agent: 'qa-browser', description: 'Tests in the browser' } },
    deviceCheck: { kind: 'browser', url: BROWSER_URL },
    qa: { browser: [DEV_SERVER] },
  };
}

export const withoutKeys = (value, ...keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

export function loadedFrom(value) {
  const folder = mainFolder();
  writeConfig(folder.root, value);
  return loadConfig(folder.root);
}

export const useBrowserConfig = (value = browserConfig()) => useConfig(loadedFrom(value));

export const fixtureText = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

export const caseOf = (level, struck = false) => ({ id: 'TC-x-01', level, struck });

export const casesBody = (...levels) => `## Test cases\n\n| ID | Kind | Level | Given / When / Then | Covers |\n|---|---|---|---|---|\n${levels.map((level, index) => `| TC-x-0${index + 1} | happy | ${level} | Given a, when b, then c | AC1 |\n`).join('')}`;

/** The testers' repositories with a service and a board; a browser config is active unless `own` asks for the kit's own. */
export async function arrangeWorld({ issues, board = {}, testOn = {}, agents = {}, bodies = {}, own = false, github: extra = {} }) {
  if (!own) useBrowserConfig();
  try {
    const repos = testerRepos(issues);
    return await withService({ rows: issues.map((issue) => ({ issue, title: `Task ${issue}`, status: 'readytest' })) }, (service) => {
      const written = Object.fromEntries(Object.entries(bodies).map(([number, body]) => [number, { state: 'OPEN', labels: [], body }]));
      const github = fakeGitHub({ realGit: true, board, testOn, agents, issues: written, ...extra });
      if (!own) github.options.testOn.push('Browser');
      const context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() };
      return {
        repos,
        github,
        context,
        async close() {
          useConfig(null);
          await service.close();
        },
      };
    });
  } catch (error) {
    useConfig(null);
    throw error;
  }
}
