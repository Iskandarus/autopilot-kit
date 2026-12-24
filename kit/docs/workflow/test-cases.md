# Test cases

Test cases turn a task's acceptance criteria into concrete checks, written into the issue before the work. In a team they are written by someone other than the author; a chat working alone writes its own. The author turns each unit and integration case into a test, and a task reaches the owner only when every case passes.

This file is a seed of the autopilot kit: the project owns it after the install and edits it freely, for example to add the device levels of its own platforms.

## Who does what

- A test designer proposes the cases for an issue that has none, reading the issue, the code and the docs it touches. It edits nothing.
- The lead weighs the proposal and writes the slug, the cases, the files, the suggested model and the dependencies into the issue body before the work starts. Product questions go to the owner first.
- The author implements every unit and integration case as a test named with its ID, and does not change a case.
- A reviewer finds each case by its ID and checks that the assertions match the Then values.
- `ready` asks for a test only of `unit` and `integration` cases, and refuses one that has no test with its ID in the name. `push` names the same cases earlier, in `missingCases`, and never refuses for them.

## Format

The issue body has a `## Test cases` section with this table:

```markdown
| ID | Kind | Level | Given / When / Then | Covers |
|---|---|---|---|---|
| TC-spaces-01 | happy | unit | Given a space named "Docs" with 2 files, when it is renamed to "Papers", then the list shows "Papers" with 2 files | AC1 |
| TC-spaces-02 | edge | unit | Given a name of 64 characters or empty, when it is saved, then 64 is accepted and "" is rejected with `nameEmpty`. Examples: "", "   " | AC2 |
| TC-spaces-03 | error | integration | Given the database answers with code 23505, when the rename is sent, then the screen keeps the old name and shows the `nameTaken` text | AC2 |
```

- **ID:** `TC-<slug>-<nn>`. The slug is the one in the issue's `Slug:` line, which is also the second half of the branch name `<role>/<slug>`. It holds no issue number. The number starts at `01`.
- **Kind:** `happy` (the main use), `edge` (boundaries and unusual but valid input), `error` (invalid input, failures, forbidden actions).
- **Level:**
  - `unit`: a fast test of the project's own test runner that needs no network, no account and no device.
  - `integration`: a test run by name that needs something real; the case says what it needs.
  - A project that tests on devices adds its device levels to its own copy of this file. `ready` does not ask for a test of them, and a case at such a level is checked by whoever the project names.
- **Given / When / Then:** observable behaviour with specific values (codes, texts, counts, exact outputs), never "works". Inputs that behave the same way are one case with an `Examples:` list, which becomes one parametrized test.
- **Covers:** the acceptance criteria it checks, `AC1`, `AC2`, in the order they appear in the issue.

## Rules

- **Fewer, sharper cases.** 2 to 5 per task, at most 6; needing more means the task is too big and is split. One case per distinct behaviour, never one per input value. One case may cover several criteria.
- **Coverage.** Every acceptance criterion is covered by at least one case. Every task with cases has at least one `happy` and at least one `edge` or `error` case.
- **An edge or error case has a reason:** a plausible bug would break it, or a criterion names it. Do not add one because the category exists.
- **Behaviour, not implementation.** No private function names, no internal structure; a case survives a reasonable refactoring.
- **Deterministic.** Say how time and the network are faked. A case that needs the real thing is `integration`.
- **Consistent across tasks.** Tasks that touch one contract expect the same behaviour. A case does not assert what a later task changes on purpose; that task updates the earlier case explicitly, with the owner's word.
- **No cases fit** (docs, design, configuration): write `None (<reason>)` and give each criterion a `Verify:` line, a command, a file that must exist, or a manual step.

## Test names

The test name carries the ID, so a script and a reader find the test of a case:

- JavaScript and Node: `test('TC-spaces-03 keeps the old name on a duplicate', ...)`, and `describe` the same way.
- Python: `test_tc_spaces_03_keeps_the_old_name_on_a_duplicate`.
- Rust: `fn tc_spaces_03_keeps_the_old_name_on_a_duplicate`, also with `test_` before `tc_`, with `pub` or `async`, and with its `#[test]` on the same line or the line above.

Known limit: the search reads single lines, so a line that begins with `fn tc_spaces_03` inside a block comment or a string of several lines counts as the test of that case.

Known limit: the search goes by the name alone, so a Rust test marked `#[ignore]`, or a `fn tc_spaces_03` with no `#[test]`, counts as the test of its case though `cargo test` does not run it.

## Changing a case

- An agreed case changes only by the owner's decision, recorded as a comment on the issue. The author, the reviewer and any tester never edit, skip or loosen one.
- A removed case is struck through (`~~TC-spaces-02~~`) and keeps its ID. IDs are never reused.
- A new case, for example for a bug found inside the task's criteria, takes the next number and is added to the issue; its test is written first.
- An author who thinks a case is wrong implements it as far as it can be and reports it under Deviations; the lead takes it to the owner.
