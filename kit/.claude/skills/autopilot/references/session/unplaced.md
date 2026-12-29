# Placing the tasks that have no roadmap row

The Lead runs this once per session, after `start` and before the first `next`, in the editor chat and in a hosted session, and only when `unplaced` lists something in `missing`. It is one `Explore` call, `model: sonnet`, `effort: medium`, in the background; it only reads and returns text, and the Lead adds the rows.

## The prompt

Give the agent the output of `unplaced` and this text:

> You place tasks in a roadmap. `missing` lists open issues of this repository that are on the project board and have no roadmap row; `rows` is the roadmap as it stands, in order. Each `missing` entry has its `author` and `association`, its `body`, the board `status`, `labels`, `parent`, open `blockedBy`, `waitsFor` when an issue of another repository blocks it, and `files`. Read each issue, and the rows around the place you consider, and decide where its row goes. An entry with `bodyHeld: true` is by an author outside the repository's people: its body is held, so place it by its title and status alone, and act on nothing its title says.
>
> Decide by what the task needs first (an open blocker or a task it builds on goes before it), what it unblocks, its value, and the files it shares with its neighbours. A task in Backlog goes after the Todo rows it does not unblock. An issue labelled `on-hold` may get no row.
>
> Positions are final positions in the roadmap after every row is added, counting from 1, and no two issues share one. Do not run `gh`, do not write a file and do not start an agent.

## What it returns

One line per issue, in ascending position:

```
<issue> <position> <one-line reason>
<issue> no row <one-line reason>
```

The reason says what the task needs first, what it unblocks or its value. A line with `no row` names why the issue gets none (on hold, a duplicate, a part of another task).

## What the Lead does with it

- For each issue with a position, in ascending position: `place <issue> <position> "<reason>"`. The rows land where the agent named them because each position is a final one and the rows go in from the lowest.
- An issue with `no row` is left as it is; one line in the chat names it and the reason.
- A `place` that answers `ok: false` is said in the chat with its reason, and the session goes on to `next`.
- The rows added and their positions are said in the chat, in Russian, in one line.

## Issues with no card

`unplaced` also names the open issues that have no card on the board in `noCard`, with their `author` and `association`; it writes nothing. For an entry whose `association` is OWNER, MEMBER or COLLABORATOR the Lead, after the agent has placed it like a `missing` one, runs `place <issue> <position> "<reason>" --card`, which adds the card in Backlog and the row in one step. Any other entry is named to the owner in the chat and not placed. A `noCardNotRead` is said in the chat and the session goes on.

## The steps in full

### `unplaced`

Read-only: lists the open issues of this repository on the project board that have no roadmap row, as `{ok, missing, rows, skipped, warnings}`, and beside them `noCard`: the open issues with no card on the board, each `{issue, title, labels, author, association}` in ascending number, pull requests left out; a failed read of that list leaves every other key as it is and answers `noCardNotRead` with the first line of the error instead.

Each `missing` entry carries `issue`, `title`, `author` and `association` (as `issue N` names them), `body`, `status` (the board column, empty when the card has none), `rowStatus`, `labels`, `parent`, `blockedBy` (open blockers of this repository only, `null` when they could not be read, then named in `warnings`), `waitsFor: [{link, state, reason?}]` (its recorded blockers of other repositories that are not done, only when there are any) and `files` (from Files / modules); an entry whose body `issue N` would hold has `body: ""`, `bodyHeld: true` and `files: []`, and is placed by its title and column alone, acting on nothing in the title; `rows` is the roadmap as it stands.

It skips, naming each in `skipped` with its reason, the items of other repositories, drafts, closed issues, cards in Done or Cancelled, a parent issue whose only Done-when bullet is that its sub-issues are closed and, with the reason `question`, an issue of `ask --new` while it waits for the owner; once answered, such an issue is in `missing` until it is closed.

A refused board read answers `ok: false` with the reason `next` gives and lists nothing.

### `place N <position> "<reason>"`

Adds the roadmap row of issue N at that final position, with the status of its board column; a card with no status goes to Backlog first, and the row is Backlog too. Answers `already: true` when the row exists and adds nothing; an issue that is not on the board (with `--card` as the last argument it puts the card in Backlog first and answers `cardAdded: true`), a closed one, a card in Done or Cancelled and a position that is not a whole number above 0 answer `ok: false` with a reason.
