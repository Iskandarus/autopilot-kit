---
name: Bug
about: Something that works wrong
title: ''
labels: bug
---

## Goal

<The behaviour that must hold after the fix, in one sentence.>

## Context

**What is wrong:** <What happens, and where.>

**Steps:** <Numbered steps to see it, with the build and the device.>

**Expected:** <What should happen instead.>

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
