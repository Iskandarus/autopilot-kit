# The failure block

The practice of reporting a failure with a category, a retryable flag and a message instead of free text.

## Why

An agent that could not finish a step used to say so in prose, spread over the hand-back sections, and an agent that was cut off left only the Status of its task notes. The Lead had to parse the prose to choose between a retry, a fixed brief, a question and a block. One block with the same keys for every role lets it decide from the fields.

An agent in a clone of another repository read its decisions from the common git dir, which there is the clone's own `.git`; it found no files and went on as if there were no decisions. An access failure was reported as an empty result.

## The block

`Failure` has nine keys: `category`, `retryable`, `message`, `attempted`, `log`, `tried`, `partial`, `state` and `alternatives`. The agent files define them; the skill and `references/quality.md` say how the Lead acts.

The four categories: `transient` (a timeout, a spent GraphQL call, a flaky test, a device not ready), `validation` (a wrong brief, case or input), `permission` (a refused command, a sign-in or a secret the owner gives), `business` (a product rule or an owner's decision forbids the step). Only `transient` is retryable, at most twice with a short wait; the other three go up.

## Rules that follow

- A refused or missing source is a failure, never "nothing found".
- An author writes the block into the Status of its task notes before it tries again, so a recovery brief has it when the agent dies before its hand-back.
- Every brief names the main folder's decisions folder by its absolute path; the `git rev-parse` path is the fallback when the brief names none, and a folder with none of its files is a `permission` failure.
- The Lead records the category in the `escalation` event; `retryable` follows from it.
