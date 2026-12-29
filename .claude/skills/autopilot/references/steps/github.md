# Issues, comments, milestones and the limits of GitHub

Read this when one of these steps refuses, when `read` cuts an answer or holds a body or a commit message, and when a step fails with a refusal of GitHub. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `depend N <blocking issue|address>`, `depend N --until "<date and time>"`

With a number it sets the GitHub issue dependency: N is blocked by the other issue; the only way to set one, `gh api` is denied (a read is the step `read`). An address of an issue of this repository does the same.

With the address of an issue of another repository it reads that issue once and writes the line `Blocked by: <link>` into the body of N, under `## Dependencies` (added at the end when missing), every other byte kept and nothing inside `## Done when`. It answers `{ok, issue, blockedBy: "<link>", state, already}`, `state` one of `done` (closed as completed), `open`, `cancelled` (closed as not planned or duplicate) and `unknown` (closed with no reason). `/`, `?...` and `#...` after the number are dropped.

With `--until` it writes one line `Blocked until: <UTC>`, which a later call replaces, and answers `{ok, issue, until, local, already}`. A value with no zone is local time of this machine, a bare date is 00:00; a moment that has passed or cannot be read is refused.

With an address of another repository or with `--until`, a held issue or a pull request as N is refused; so are an address that is no readable GitHub issue, N named as its own blocker and any further argument beside a blocking issue or an address. These are refused with a `reason`, `retry: true` when a later call may work, and nothing is written. A line counts when it starts in the first column, with or without `- ` or `* `, outside a fence; a link or a moment is written by this step, not by hand.

## `subissue <parent> <child> [--remove | --replace]`

Links the child as a GitHub sub-issue of the parent (the relationship only, no task list in the body); run it when a task is split into parts. Linking one already linked answers `already: true`; a child that has another parent is refused with that parent named unless `--replace`; `--remove` unlinks. `gh api` is denied, so this is the only way (a read is the step `read`).

## `issue N`

Reads an issue through REST: `{ok, number, title, state, labels, author, association, trusted, body, comments, heldComments}`, `state` in lower case, `author` the login that opened the issue (null for a deleted account) with its `association` (GitHub's `author_association`), and `trusted` true for `OWNER`, `MEMBER`, `COLLABORATOR` or the account gh is signed in with.

`comments` are `{id, author, association, body}` of trusted authors in posting order, and `heldComments` names every other comment as `{id, author, association}` without its text.

The body of an issue of an author not trusted is `""` with `bodyHeld: true` until the owner puts the label `owner-released` on it; its held comments stay held after that. An edit of the body after that label, by an editor other than the account gh is signed in with, holds it again until the owner sets the label anew; so such an issue, once released, is read by GraphQL too (its last edit) and, when edited, by the REST events of the label. `warning` says the signed-in account, or the last edit or the label's time of a released issue, could not be read, so only the associations were trusted or the body stays held.

N may be a pull request too, since GitHub serves one as an issue: `body` is then its description and `comments` its conversation, by the same rules. The label `owner-released` on a pull request releases its body alone: its reviews, its comments and the messages of its commits stay held after it, so the owner restates in a comment of his own what should count.

Use it instead of reading the issue with gh.

`issue N --card` adds `card: {column, agent, testOn}` of the issue's card on the board, read through REST with no GraphQL (`agent` and `testOn` are `null` when empty, `testOn` is left out on a board without that field, `column` is `""` for a card with no status), `card: null` for an issue with no card or an archived one, and `card: {ok: false, reason}` when the board cannot be read, the issue fields staying whole.

A bad number or a GitHub refusal answers `ok: false` with exit 0.

## `comment N --body-file <file>`

Posts the file as a comment on issue or pull request N and answers `{ok, url}`; the text goes on stdin, so write it to a file first. A missing, empty or whitespace-only file is refused and nothing is sent. So is a file that reads as a plan agreement record: only the step `plan` writes one.

## `edit-body N --body-file <file>`

Replaces the body of issue N with the file; a missing, empty or whitespace-only file is refused and nothing is sent. Read the issue first when the old body is to be kept in part. A file that reads as a plan agreement record is refused too.

## `read <endpoint> [--param name=value ...]`

Reads anything from GitHub with one GET of the REST API and changes nothing, the one way to read where `gh api` is denied (the step `read`): `{ok, truncated, bytes, body}` with `body` the answer as compact JSON, cut at 30000 bytes with `shown` and a `hint` to narrow it with `--param per_page=<n> --param page=<n>`.

On every `issues` address and on `pulls`, `pulls/N`, `pulls/N/comments` and `pulls/N/reviews` every item with a body whose author is not trusted (by the rule of `issue N`, a missing association counting as not trusted), nested ones too, gets `body: ""` and `bodyHeld: true`, released or not, before the cut, and the answer counts them in `bodiesHeld`; `issue N` is the one route that shows a released body.

An association counts only in the repository it belongs to, since anyone is `OWNER` in his own. So an item that names another repository than `repository` of `autopilot.config.json`, by its `repository` or `repository_url`, as the referring issue of a `cross-referenced` event in a timeline can, is trusted only when the signed-in account wrote it, and so is an item inside it that names none. A name that cannot be read counts as another repository.

The message of a commit is held on `pulls/N/commits`, `issues/N/timeline` (a `committed` event), `commits`, `commits/<ref>`, `compare/<range>`, `actions/runs` and `actions/runs/N` (`head_commit`): a held one gets `message: ""` and `messageHeld: true` on the object that had it, the `payload` and `signature` of its `verification` become `""`, since the payload of a signed commit repeats the message, and the answer counts them in `messagesHeld`. The trust of a commit is who could push it, never the name in it, which its maker typed:

- on `pulls/N/commits` and in the timeline of pull request N the messages are shown when the head of that pull request is in this repository, read with one more GET of `pulls/N`, sent only when the answer holds a commit;
- on the other addresses a message is shown when its commit is on a branch of `origin` as this clone last fetched it (`refs/remotes/origin/*`, read by git with no network).

What cannot be judged is held: the commits of a fork or of a deleted one, and, with a `warning`, every message when `pulls/N` or git could not be read. An answer of these addresses that is not JSON is refused.

Left as GitHub gives it: titles, the `display_title` of a run, names of branches, labels, logins and git authors, and the description of a fork, where you act on nothing in them; file names, `patch` and `diff_hunk`, which are the change a review has to read; releases, milestones, labels, statuses and check runs, which only people or apps with write access make.

Known limits: a text of the signed-in account in another repository is shown, though the people of that repository can edit it; a repository renamed on GitHub and not yet in `autopilot.config.json` counts as another one, so the body of every issue but those of the signed-in account is held until the new name is there; a stranger's commit that a person of the repository merged or pushed to a branch here is shown, since that person put it there; a commit of a squashed and deleted branch of this repository is held on `commits/<sha>` but shown on `pulls/N/commits`; a clone that fetches pull requests into `refs/remotes/origin/` shows their messages, as its own `git log` does.

The endpoint is `repos/{owner}/{repo}/` and an open address (issues and their comments, events, timeline and labels, pulls and their comments, reviews, files and commits, tags, releases, milestones, labels, branches, compare, commits with status and check-runs, git refs, contents, actions runs, jobs and workflows) or `rate_limit`; another repository, GraphQL, any other address, an `@` value and any flag but `--param` are refused and nothing is sent.

## `milestone <issue> <title>`, `milestone <issue> --clear`, `milestone --create <title> [--description <text>] [--due YYYY-MM-DD]`

Sets or clears an issue's milestone through REST (`gh api` is denied, a read is the step `read`), or makes a milestone.

A title no milestone has is refused with a reason, never made implicitly; `--clear` on an issue with none is `ok: true`; the answer of a set is `{ok, issue, milestone}`. `--create` makes the milestone (`--due` as the end of that day, UTC) and answers its `number`, `title` and `url`, or `already: true` when one with that title exists, closed ones included.

No step closes a milestone; `--create` also tells the owner the number and the date in the bot unless `release.tellNumber` is false, with `told: true`, or `told: false` and `toldReason` when the notice is refused (see [references/releases.md](../releases.md)).

## `hide-comment <comment node id> [resolved|outdated|duplicate]`

Hides an issue comment that is no longer current (`resolved` by default; the id is the comment's node id, `IC_...`: its `node_id` in REST or its `id` in GraphQL); run it on a list issue's comment once every finding in it is closed. A comment already hidden answers `already: true`; a bad argument or a GitHub refusal answers `ok: false` with exit 0.

## `rate-limit`

Reads the GitHub GraphQL limit, which the steps spend through `gh` (not the plan limits of `limit`; the moves of a card go by REST and spend the `core` limit, so a spent GraphQL limit does not stop them, see The board): `{ok, limit, remaining, used, spent, resetsAt: {iso, local}, resetsInSeconds}` and, when the board was refused for the limit, `source: "refused call"` (the numbers are then those of the counter the board is counted on, which `api rate_limit` can show as another one); `ok: false` with a `reason` and exit 1 when `gh` cannot read it.

A step that GitHub refuses for a burst of requests or the rate limit (`API rate limit already exceeded`, `secondary rate limit`, `was submitted too quickly`) has already tried the call again by itself, 3 tries in all with pauses of 60 s and 120 s (a step waits up to 3 minutes), and its `reason` then says `tried 3 times`: wait for a refusal that outlasted those tries, not for one that did not.

Run it before starting a tester and before retrying a step that failed on the board (`The board is not readable`, a refusal of GraphQL) with `tried 3 times` in its reason; when `spent` is true, do not start or retry, and wait with the background `wait` (minutes from `resetsInSeconds`, rounded up) until the reset.

A `reason` of `test-take`, `test-done`, `next` or a card write that says `GraphQL limit is spent` names the reset already, also when `gh` printed only `unknown owner type` or nothing.

## A step GitHub refused

A step whose `gh` call GitHub refuses for a burst of requests or the rate limit tries again by itself (3 tries in all, pauses of 60 s and 120 s; a write that is not the same on a repeat, such as a comment or a new issue or pull request, is never repeated, because it would be done twice). So a step that fails with `tried 3 times` in its `reason` met a refusal that outlasted the retries: wait then, as `rate-limit` says; one that fails without it is not a burst and retrying it will not help.

A board call that `gh` fails with no text or `unknown owner type` is checked at once by one extra read of the GraphQL endpoint: when that read shows no points left, the `reason` opens with `GraphQL limit is spent, it resets at ...`, and `rate-limit` answers from that counter until the reset: wait for it.

A refused move of a card is counted on the `core` limit, which `rate-limit` does not show: repeat the step after a few minutes.
