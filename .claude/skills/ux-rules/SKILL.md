---
name: ux-rules
description: General UX rules for every task that changes what a person sees or does in a user interface, with the part of the test designer, the author, the reviewer and qa, and the ways to check each rule. Use when writing test cases for, building, reviewing or checking a UI change.
---

# UX rules

They hold for every view a person uses, whatever it is built with. A task that changes no view and no text a person reads needs none of this.

## Rules

- UX-01: Design the transitions between states, not a screen.
- UX-02: Every view has the states none, one, many, loading and error.
- UX-03: What a person looks at or is about to press does not move without their action.
- UX-04: One main action.
- UX-05: Errors say what happened and what to do.
- UX-06: There is an undo.
- UX-07: Entered data is never lost.

## Your part

Read your own row, and in that file only the section it names. Every path here starts at the project root.

| Role | Read |
|---|---|
| test designer | `.claude/skills/ux-rules/references/roles.md`, section `## Test designer` |
| author | `.claude/skills/ux-rules/references/roles.md`, section `## Author` |
| reviewer | `.claude/skills/ux-rules/references/roles.md`, section `## Reviewer` |
| qa | `.claude/skills/ux-rules/references/roles.md`, section `## QA` |

The rows are for the work, not for the name of your role: whoever does the work of a role takes its row. In a team with no qa, the reviewer also takes the row of qa and checks the running app; what they cannot run is `not checked` with the reason.

## Why and how to check

`.claude/skills/ux-rules/references/rules.md` holds, for each rule, why it holds, a bad example and how to check it.

The ways to check on a platform:

- web: `.claude/skills/ux-rules/references/platforms/web.md`
- Flutter: `.claude/skills/ux-rules/references/platforms/flutter.md`

For any other platform, find a way to check each rule, try it on the project until it shows both a pass and a failure you caused on purpose, and write it down in the project's platform file.

A check ends as `pass`, `fail` or `not checked`. A rule you could not check is `not checked` with the reason, never `pass`. Say what you did and what you saw, so another person can repeat it.

## The project's own files

The skill's files are the same in every project and are not edited there. The project keeps its own in these files; when its configuration names other paths for them, those are the ones.

- `docs/ux/profile.md`: the users, the 3 main scenarios and the platforms. Read it first; the scenarios say which views and transitions matter most.
- `docs/ux/rules.md`: the rules the project learned. Each has an ID that starts with `UX-P`, so it never meets a rule added above later. They hold beside the rules above.
- `docs/ux/platform.md`: the way to check a platform that has no file above, or what this project needs on top of one (how to start the app, how to fail a request, where the test data lives).

A file that is not there yet is no reason to skip a rule.
