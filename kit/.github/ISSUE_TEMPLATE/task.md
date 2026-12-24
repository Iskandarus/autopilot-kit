---
name: Task
about: A piece of work for the roadmap
title: ''
labels: enhancement
---

## Goal

<What this achieves, in one or two sentences.>

## Context

<Why it is needed and what the reader must know. Cut the guesswork the author would otherwise do.>

Slug: `<slug>` (branch `<role>/<slug>`, test case IDs `TC-<slug>-<nn>`)

## Acceptance criteria

- [ ] AC1: <an observable result>
- [ ] AC2: <an observable result>

## Done when

<The state of the world when this is finished, one or two sentences.>

## Files / modules

- `<path>`

## Test cases

Format and rules: docs/workflow/test-cases.md. Write `None (<reason>)` with a `Verify:` line per criterion for a docs, design or config task.

| ID | Kind | Level | Given / When / Then | Covers |
|---|---|---|---|---|
| TC-<slug>-01 | happy | unit | Given <state with values>, when <action>, then <result with values> | AC1 |

## Dependencies

<None, or the issues that must merge first. Set them as GitHub issue dependencies and name them here too.>

## Suggested tier

**<light|main|strong>** (confidence: <High|Medium|Low>). <One-line reason.>

The old line Suggested model is still read: Haiku, Sonnet and Opus as light, main and strong.
