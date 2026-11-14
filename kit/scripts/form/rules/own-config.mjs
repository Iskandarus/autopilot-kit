// This project's autopilot.config.json, for the tests that run the form check in a throwaway repository.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OWN_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const CONFIG_FILE = 'autopilot.config.json';
export const OWN_CONFIG_TEXT = readFileSync(join(OWN_ROOT, CONFIG_FILE), 'utf8');
export const OWN_FORM = JSON.parse(OWN_CONFIG_TEXT).form;

export const TODAYS_OUTPUT = `repo form check, commit X, 24 files known to git

== non-ASCII characters (first three per file)
app/lib/a.dart:1:4 U+041F
app/lib/a.dart:1:5 U+0440
app/lib/a.dart:1:6 U+0438
docs/b.md:1:3 U+2014

== task references (#<n>, PHA-<n>)
docs/c.md:1 #${123}

== files past 350 lines
docs/a.md 351 lines (ceiling 350)

== folders past 7 files
docs/x/ 8 files (ceiling 7)

== team plugins enabled in the committed settings
clean

== HTML, CSS, JS files forbidden in docs/
clean

FAILED: repo form, 7 finding(s).
Owners of the files above: Docs, the Flutter engineer.
Exceptions live in the form section of autopilot.config.json, each with its reason.
`;
