# Questions, answers and corrections

Read this when `ask` or `answered` refuses or prints `"retry":true`, when a note of the owner arrives, when the owner answers a question in the chat, when the owner agrees the plan of a feature in the chat, when a plan goes to the bot to agree or `next` answers `plansAgreed` or `plansDeclined`, or `plan` answers a key its row does not explain. A heading named here with no file is one of [SKILL.md](../../SKILL.md).

## `ask N "<question>" "<option>"... --ru-question "<question in Russian>" --ru-option "<option in Russian>" ... [--ru-title "<title in Russian>"]`

The English question on the issue and the Russian question in the bot with the options as buttons: one `--ru-option` per English option, in the same order, the first ending with the Russian recommended suffix of `scripts/autopilot/strings.ru.json` as the English one ends with `(recommended)`, or the step refuses and posts nothing.

An option, a question or a title longer than the service takes is refused before anything is posted, naming which one, its length and the limit.

It also refuses and posts nothing when the question holds at least three of an entry's words of four letters or more, and at least a third of them, listing such entries of any decisions file or archive in `decisions`; call it again with `--decisions-read` only when none of them answers it.

Once the service takes it, the card goes to Waiting for owner, which is checked: when the card does not move the answer is `"ok":false` with `"retry":true`, and a repeated call only moves the card, with no second question in the bot; a mark of the post that could not be cleared after the move answers `"retry":true` the same way; a state file that could not be written before the post answers `"retry":true` too, with nothing sent to the bot.

## `ask --new "<title>" "<question>" "<option>"...` with the same flags

A question to the owner that belongs to no task: makes an issue with that title, with no roadmap row, and goes on as `ask N` on it, so the answer comes back through `next` in whichever session runs then. Every refusal of `ask N` but that of the service comes before the issue is made, and every answer after it carries `issue`.

A repeat with the same title and question, whatever its options, uses the open issue it already has: it finishes what was cut, or answers `already: true` when the owner has the question. Another title makes it another question. `ok: false` with no `retry` after the issue was found names what to do with that issue or, when the service refused what was sent, what to fix: call `ask --new` again with the same title and question then, which uses that issue.

Such a question is not part of the shift and does not hold the session. Once it is answered, do what the answer says and close the issue with a comment that says what was done.

## `answered N "<the owner's words>"`

Closes the open question of issue N with the answer the owner gave in this chat, as `next` does with one from the bot, also when another session asked it: puts the words on the issue, moves the card to Todo only when it stands in Waiting for owner, and answers one item as in `answered` of `next` (see What `next` returns). When the owner chose one of the options, give that option word for word as the question holds it in English; give any other words as the owner wrote them.

`ok: false` with `retry: true` says it is not recorded yet: call it again with the same words, and nothing is posted twice.

A refusal because the issue has no open question carries `lastAnswer: {question, answer, at}` when an answer of the chat closed one before: when that is the same word of the owner, a repeated call found it recorded and nothing is left to do.

## `plan <parent> --agreed-in-chat --ru-file <file> --judged <file>`, `plan --task N`

Run `plan <parent> --agreed-in-chat --ru-file <file> --judged <file>` only on the owner's own words in this chat that agree that plan, never on your own reading of a silence, a summary or an agent's words. A hosted session (`AUTOPILOT_HOST` set) is always refused, even when the owner writes in its chat: no step can tell the owner's words there from the prompt of the host. Send the plan with `--propose` below, tell the owner to press Agree in the bot, and never take words in that chat for the agreement. The parent holds a `## Plan` section with `### Implementation`, `### Limits`, `### Decisions` and `### Trade-offs`, and its tasks are its sub-issues, each with a `Role:` and a `Slug:` line and a `## Done when` section. The step posts one fixed comment on the parent, `Plan agreed: version <n>` with who agreed, when, the hash of the plan and one line per task with the hash of its Done when, and then sends the plan in Russian from the file to the bot, as the same page as `--propose` below with the version on it and with no card, so the owner sees every agreement outside the session (sent before the comment when a task names owner paths, see below). Only an unedited comment of the signed-in account in exactly that form counts as an agreement.

Write the file and have its short texts judged (both forms are below) before asking the owner to agree in the chat, when that can be done. A refusal over the file means the agreement is not recorded yet: put the file right and call again at once.

A task that will change files left to the owner names them in one line of its issue, `Owner paths: kit/.claude/skills/, kit/docs/workflow/test-cases.md`, in the first column and outside a fence; without the line it names none, and a pull request that changes one goes to the owner's press. An entry is a file, or a folder ending in `/`, as git prints it, with no `*`, comma, backtick or double quote, and it is an entry of `autoMerge.ownerPaths` on `origin/main` or lies inside one; with `autoMerge.agreedSecurityPaths` true there it may be an entry of `securityPaths` or lie inside one instead. Before asking the owner to agree in the chat, show there the owner paths of each task, name those that are security paths, and say that the session will merge changes to them without the owner's press. With such a line in any task:

- both ways check it before the file is read, against the configuration and the kit lock on `origin/main`, and refuse with a `reason` and no `source`, with nothing sent: two such lines, a malformed entry, an entry that is or holds a path no agreement lifts (the floor of the kit, a file of the kit lock, the hooks folder, and `securityPaths`, but for an entry inside one with `autoMerge.agreedSecurityPaths`), or one no entry of `autoMerge.ownerPaths` covers;
- the page names in a marked block near its top the tasks with security paths and those with other owner paths, and inside each task its entries, the security paths on a line of their own; the caption names the tasks with security paths. The card, and the notices where they go out, show between the Russian title and the Russian Done when of the task each entry as a whole folder or as a file the session merges without the owner's press; the security paths stand on a line of their own before the others, and the title of their task starts with a mark, on the card too;
- in the chat the page goes first, and the record is posted only after the bot took it, or all the notices in its place. Otherwise the answer is `ok: false` with `the agreement is not recorded` and why: the same call again sends the page, or every part, again;
- the line of the task in the record ends with the entries, and `merge` lets the session merge only the paths they cover, letter case and all. A folder never covers a file with its own name;
- the entries the page and the card showed as security paths stand once more in the last line of the record, `Security paths: <entry>, <entry>`, which a record without any does not have. `merge` lifts a security path only by an entry of that line, so a path that was an ordinary owner path when it was agreed and is a security path now goes to the owner's press until a new agreement shows it as one.

- `ok: true` with `plan`, `version`, `tasks` and `told`: the record is posted. `told: true` means the bot took the page, or all the notices in its place. `told: false` with `toldReason` says it did not take the page, or not the whole text of the notices, naming the part when it took an earlier one: say it in the chat; the same call again sends the page, or every part from the first, and posts nothing.
- `again: true`: the newest record already holds the plan as it reads now, with the same security paths, and no refinement below follows it, so no comment was posted, and the page went to the bot again; `told: false` with `toldReason` comes only when it did not.
- `ok: false` with `reason`: nothing was posted or sent. The reason says why, such as a Plan section or a part of it missing or empty, a sub-issue with no or a malformed Role, Slug or Done when, no sub-issues at all, a sub-issue of another repository, text outside the four parts, or a file `--propose` would refuse for anything but a limit of the card.

`plan <parent> --propose --ru-file <file> --judged <file>` sends the same plan in Russian to the owner to agree in the bot, the way for a hosted session: one file, `plan-<parent>.html`, with a short caption, and then the plan card. The page opens in any browser, light or dark, and loads nothing. From the top it holds

1. the project, the number of the plan, its version when it was agreed in the chat, and the number of tasks; a proposed plan shows no version, as the service gives it only with the card;
2. the title of the parent and the lead of the short texts;
3. the marked block with the numbers of the tasks whose security paths, and of those whose other owner paths, merge without the owner's press; it is left out when there are none;
4. each task folded: its number, title and outcome outside, its points and its paths inside;
5. the trade-offs, the decisions and the limits, each folded: its sentence outside, its points inside;
6. the full Russian text folded at the bottom: the four parts, then each task with its whole Done when.

The caption is plain text of at most 1,024 characters: what the plan is, the lead, the numbers of the tasks with security paths, and that the details are in the file. When it is too long only the lead is cut, after a whole word; when even the rest has no room, the step refuses before anything is sent, and the plan is split.

Only a service that has no `/api/files` yet gets notices in place of the page, with the short texts and the judgement asked for all the same. First come the notices: the title of the parent in Russian at the head of each, the four parts of the plan, and every task with its number, role, slug, Russian title and whole Done when; a text past the limit of one notice goes in parts in order that each say which part of how many they are.

After the page or the notices comes the plan card, under the parent's milestone, or naming no release when the parent has none, with each task's role, slug and, as its Done when, the Russian title followed by the Russian Done when. The card has no field for the title of the parent and prints only the first line of each Done when, the title of the task, so the page is where the owner reads the whole plan.

The file, the same for both ways, is JSON in UTF-8, written outside git (the session scratchpad) and never committed:

```json
{
  "title": "<title of the parent in Russian>",
  "plan": {
    "hash": "<plan of source>",
    "Implementation": "<text in Russian>",
    "Limits": "<text in Russian>",
    "Decisions": "<text in Russian>",
    "Trade-offs": "<text in Russian>"
  },
  "tasks": {
    "501": { "hash": "<501 of tasks of source>", "title": "<title of the task in Russian>", "doneWhen": "<Done when in Russian>" }
  }
}
```

- `plan` holds `hash` and the four parts, `tasks` every task of the plan by its number, and neither any other key. Translate the whole text of each part and each Done when, leaving nothing out: the owner agrees what the Russian text says, and the record holds the hashes of the English one.
- `hash` is the hash of the English text the translation was made from. Every refusal about the file carries `source`, `{"plan": "<hash>", "tasks": {"501": "<hash>"}}`, with the hashes of the plan as it reads now, so call `plan <parent> --agreed-in-chat` once without `--ru-file` to get them (a hosted session calls `--propose` without it instead): without the file it always refuses and records nothing, so it may be called for this at any time, also before the owner agreed, and it gives them for a plan of more than 20 tasks too, where `--propose` does not. A plan refused before the file is read, as not complete or with text outside its four parts, has no `source` yet: put the plan right first. When the step says the text was made for another version, translate the changed text again first and only then take its new hash from `source`: a new hash over an old translation shows the owner a plan that is not the one recorded.
- For a task with an `Owner paths:` line `source` holds `ownerPaths`, `{"501": ["<entry>", ...]}`, and the file needs the same list as `ownerPaths` of that task, beside its `hash`, `title` and `doneWhen`. Without it the refusal names `tasks.501.ownerPaths` as missing; a list that differs, or one given for a task with no such line, is refused as made for another version. The lines the owner reads are written by the step from that list and count toward the 3,000 characters below.
- The title of the parent has at most 256 characters. The card, and so only `--propose`, takes at most 20 tasks, a task's title of at most 100 characters, the mark of a task with security paths included, and the title and the Done when of a task together, with the line break between them, of at most 3,000.
- A Russian file that is not given, not readable, not JSON, not complete (a part or a short text missing, blank or with no Cyrillic letter), made for another version of the plan, too long or with a part, a task or a key of `short` it has no place for is refused with the `reason` that names what is wrong; nothing was sent, and a card sent earlier stays valid.
- The Plan section on the parent holds its four parts and nothing else: text before the first `###` heading, another `###` heading or a part named twice is refused before the file is read, because the hash would cover text the owner never saw. Move that text into a part; a `####` heading inside a part is fine.

The same file holds the short texts of the page under one more key, `short`, also where the service takes no files:

```json
{
  "short": {
    "lead": "<one to three sentences in Russian: what changes for the owner>",
    "Trade-offs": { "sentence": "<one sentence>", "points": ["<point>"] },
    "Decisions": { "sentence": "<one sentence>", "points": ["<point>"] },
    "Limits": { "sentence": "<one sentence>", "points": ["<point>"] },
    "tasks": { "501": { "outcome": "<one sentence>", "points": ["<point>"] } }
  }
}
```

- Each text is Russian. `lead` has at most 500 characters, a `sentence` and an `outcome` 160, a point 240, and `points` is a list of 1 to 8 texts. `tasks` names every task of the plan, and no other key is taken. What the texts must hold is in The short texts of a plan in [quality.md](../quality.md).
- A path written in a short text shows nothing as agreed: the page names the paths from `ownerPaths`.

The file of `--judged` is what a separate reviewer wrote on those texts, JSON in UTF-8 and outside git too:

```json
{ "texts": "<texts of source>", "same": true, "why": "<the reason>" }
```

- `texts` is the hash of every full and short text of the Russian file, with its hashes and owner paths. Call the step with the complete `--ru-file` and no `--judged`: it always refuses, sends nothing, and its `source` holds `texts`. A refusal over the full or the short texts has no `texts` yet, so put those right first.
- The file is refused when it is missing, not readable, not JSON, of other texts than the Russian file holds now, with no `why`, or with `same` anything but `true`; the last names the `why` of the reviewer. After any change of a text, a hash or an owner path have the texts judged again; another layout of the file keeps the judgement.

The step answers `ok: true` with `plan`, `version` (the version of the service an Agree on this card stores, one past the newest agreed one) and `card`, and keeps in the run state the hashes of the English Plan and Done when texts and of the text on the card. `ok: false` with `reason` keeps nothing new: a plan of over 20 tasks (nothing was sent), a page or a part of the text the bot did not take (no card was sent, no notice took the place of a page that failed, and a card proposed earlier stays valid), the service does not take plans yet (agree the plan in the chat instead; in a hosted session ask the owner to update the service, or to agree the plan in the editor chat), the service refused a field the reason names, or the card was sent but the newest agreed version could not be read (a press on it records nothing). A changed plan is proposed again; the new card replaces the older one in the bot, and a press on an older card records nothing.

Known limit: when the service fails on the card after the page or the notices went out (a 502 of Telegram, or an answer that never came), the owner has the plan and no card; the same call again sends both.

Known limit: the step waits up to an hour for the service to take the page, where a notice waits 20 seconds. A call stopped in that time may have brought the page to the owner with no card, and may leave the page in the temp folder of the machine; the same call again sends both.

Known limit: the step cannot tell who wrote the judgement. That a separate reviewer did is a rule of the session, and the full text at the bottom of the page is how the owner sees a wrong one.

Known limit: a question or a summary near 3,000 characters with some 50 code spans or more, and a plan card of 20 tasks with long titles, can lose its end in the bot; the whole text is on the issue, on the pull request or on the page before the card. Shorten the text and send it again.

Known limit: a word written right after a closing fence, alone on its line (three backticks and `word`), can be missing in the bot when the block is split over two notices; start the text after a block on a line of its own.

Known limit: a heading indented by spaces or underlined with `---`, and a line that opens and closes a fence of three backticks by itself, are read as text of the section they stand in, though GitHub shows them otherwise, so a fifth heading written so is not refused, and what follows such a fence goes under the same hash. Start each heading with `#` in the first column and write a one-line command in single backticks.

`next` carries out the press on that card. Agree posts the same record on the parent, once, with `By: the owner in the bot, version <n> of the service`, the hashes of the English texts the proposal was made of, so a Plan edited since leaves its tasks out with `planChanged`, and the security paths the card showed when it was sent, whatever `origin/main` lists at the press; it is listed in `plansAgreed` as `{plan, version, serviceVersion}`. An entry with `recorded: false` and `reason` posted nothing, as the press was not of the card proposed from this run state: propose the plan again. Not yet is listed in `plansDeclined` as `{plan}`: ask the owner what to change (A decline in [plans.md](../next/plans.md)). A Not yet on a card older than the one that waits is listed as `{plan, recorded: false, reason}`, and nothing is asked of the owner.

Known limit: a record of the bot on the parent with the same version of the service counts as that press done, whatever it holds, so after a service whose versions start again (a restore from an old backup) a press can be answered as recorded with the record of another card; `plan --task` then refuses its tasks, and `plan <parent> --propose --ru-file <file> --judged <file>` again puts it right.

`plan --task N` answers `inPlan: true` with `plan`, `version` and `by` (`chat` or `bot`), `change` when a refinement below holds its Done when, `ownerPaths` when the plan was agreed with some for the task, and `securityPaths`, those of them the owner was shown as security paths, when there are any, or `inPlan: false` with `reason`, and `plan` and `version` when an agreed plan was found:

- `noPlan`: no parent of this repository with an agreed record holds the task.
- `notInPlan`: neither the newest agreed version nor a refinement of it lists it: it was linked after the agreement or unlinked since, or the task it was split out of reads otherwise now.
- `planChanged`: the parent's Plan section changed after the agreement.
- `criteriaChanged`: the task's Done when is neither the agreed one nor that of its newest refinement; ticked boxes, line ends and trailing spaces do not count.
- `taskChanged`: its `Role:`, `Slug:` or `Owner paths:` line changed: an entry, their order, the line added, taken out, doubled or malformed.

A task out of the plan comes back into it only by the agreed text put back, by a refinement below, or by the owner's new agreement: show the owner what changed, translate it in the file, have the short texts judged again and run `plan <parent> --agreed-in-chat --ru-file <file> --judged <file>` again on their words, or `--propose` with both files in a hosted session.

Known limit: an unlink is read from the `parent_issue_removed` event of the task's timeline, whose shape is taken from the event of a link, as no real unlink has confirmed it yet; if GitHub words it otherwise, an unlinked task answers `noPlan` where `notInPlan` is meant, never a wrong `inPlan`.

Known limit: inside a fenced block, a fence line with an info string (three backticks and `js`) is read as its end, so a heading in the rest of that block can end the Plan section or a Done when early.

Known limit: a parent is read with its first 100 sub-issues; the record lists those, and a task past them answers `notInPlan`.

## `plan <parent> --refined --judged <file> --ru-file <file>`

A Done when the owner agreed may be made more exact, and a part of it may move to a new sub-issue of the parent, before the work with no new press. Edit the issues, have a fresh reviewer compare the texts (see Refining an agreed task in [quality.md](../quality.md)), and call the step once for the parent, before `begin`: it takes every open task of the plan that reads otherwise. A hosted session runs it as well: it records no word of the owner, who is told in the bot. In order it

1. refuses what no refinement carries, before any file is read: a changed Plan section, a changed `Role:`, `Slug:` or `Owner paths:` line of an agreed task or of one split out before, a new sub-issue while no agreed task reads otherwise, and a reworded or new task whose work has begun, which is when the branch `<role>/<slug>` exists here, as `origin/<role>/<slug>` or on the remote, which `git ls-remote origin` is asked for, or a pull request in any state came from it. What cannot be read is refused too. A closed task is left as it is;
2. reads the file of `--judged` and refuses a judgement that is missing, starts from another text than the agreed one, is of another text than the issue holds now, says anything but `"same": true`, or lets the task have fewer `- [ ]` items than agreed, counted with those split out of it. An earlier refinement is never the start, so small steps cannot drift. It refuses a new task that may not join too (below), and another text for a task while the work on a part split out of it by any refinement of this agreement has begun, or that cannot be told, and `with` does not name that part, be it closed or no longer a sub-issue. A part dropped before any work lets its criterion go back or into another part, and comes back itself only before its work too, as a new one does;
3. sends the owner the old text, the new text and the reason in Russian from the file of `--ru-file`, in as many notices as they take;
4. posts one fixed comment on the parent, only after the bot took all of them. Otherwise the answer is `ok: false` with `the refinement is not recorded`, and the same call again sends every part again. When GitHub does not confirm the comment after the bot took the text, the answer says that whether the refinement is recorded is not known, and the same call tells: it says there is nothing to record when the comment is there, and else sends the text again and posts it.

The file of `--judged` is what the reviewer wrote; both files are JSON in UTF-8, outside git:

```json
{ "tasks": { "501": { "was": "<the agreed Done when, word for word>", "to": "<to of source>", "same": true, "why": "<the reason>" } } }
```

```json
{
  "title": "<title of the parent in Russian>",
  "tasks": {
    "501": { "agreed": "<agreed of source>", "to": "<to of source>", "title": "<title of the task>", "was": "<the agreed Done when>", "doneWhen": "<the new one>", "why": "<the reason>" }
  }
}
```

For 503 split out of 501 the entry of 501 in the file of `--judged` also has `"with": [503]`, and the file an entry `"503": { "to": "<to of source>" }`, which says the text of 503 the reviewer read. That entry needs no `same`, but one with any other value than `true` is refused with its `why`. In the Russian file 503 has `to`, `title` and `doneWhen`.

The texts of the second are all in Russian, each whole. A refusal over a file carries `source`, `{"version": 1, "tasks": {"501": {"agreed": "<hash>", "to": "<hash>"}, "503": {"to": "<hash>"}}}`, the hashes of the agreed and the present Done when, so call the step without a file first to get them. A task refined earlier that stands is in it only when a part split out of the same task reads otherwise. Neither file holds a task that is not refined.

`ok: true` comes with `plan`, `version`, `change`, `reworded`, `split` and `told: true`. The comment is

```text
Plan refined: version 1, change 1
By: the reviewer
At: 2026-12-21 14:30 (09:30 UTC)
Plan: <hash>
Reworded: 501 <agreed hash> <new hash>
Split: 503 core/x-three <hash> from 501
```

- It counts by the rule of an agreement: an unedited comment of the signed-in account in exactly that form, whose every line fits the agreement. A doubtful one counts for nothing, and `comment` and `edit-body` refuse its text.
- It belongs to the agreement it follows: a new one ends it, whatever its version.
- Each `change` names only the tasks it refined, and the newest one that names a task holds for it. So a task refined earlier and begun since needs nothing when another is refined.
- It lifts no path: the owner paths and the security paths of the task stay those of the agreement, as the owner was shown them.
- A task split out joins when a judged entry names it, it is an open sub-issue of the parent with the role of its source, and each entry of its `Owner paths:` line is one of its source's; the line `Split:` then ends with those entries, and one is a security path only when the owner was shown it as such for the source. The source is a task the owner agreed, never one split out itself, and its text has to change, or nothing was split out of it. A task split out once stays with its source: it does not move to another, which would leave its part of the first in no issue.
- A task split out is in the plan only while its source reads as the same record holds it. So a source reworded again is judged again together with every open task split out of it, and one put back to the agreed text takes them out of the plan (`notInPlan`).
- A task with no agreed source does not join, as there is no agreed text to compare it with: the owner agrees it with `plan <parent> --propose`. While such a task is open under the parent, the step records nothing for the others either.
- When the owner objects, put the agreed text back into the issue: the agreement then holds as it was.

Known limit: the step cannot tell who wrote the judgement. That the reviewer is fresh is a rule of the session, and the notice is how the owner sees a wrong one.

Known limit: work begun on another computer and not pushed yet is not seen.

Known limit: a part whose work has begun may be named in `with` as it reads, and the code cannot see that a criterion of it stands in other words in its source or in another part too. The reviewer refuses that.

Known limit: a refinement counts again when its text comes back into the issue after the agreed one was put back, even if the work began in between. The agreement recorded once more on the owner's words, with `--agreed-in-chat`, ends it for good.

Known limit: once the work on a task split out has begun and that task is closed or unlinked from the parent, its source is no longer refined, as the part cannot be judged with it: the owner agrees another wording with `plan <parent> --propose`. While a closed part is still a sub-issue and the source reads as recorded, another part of it can be refined with the closed one named in `with`.

Known limit: work on a task split out that ran under another slug than its refinement recorded is not seen once that task is closed or unlinked. Such a task is out of the plan (`taskChanged`), so its merge was the owner's press.

Known limit: a task that takes the place of one split out and dropped needs a slug of its own. With the same slug its work reads as that of the dropped task, and its source goes to the owner with `plan <parent> --propose`.

Known limits of owner paths agreed with a plan:

- The kit cannot see the chat: it proves only that the bot took the text with the paths before the record was posted.
- The card prints only the title of each task, so the owner reads the paths on the page before it.
- When GitHub refuses the record after the page went out, the bot has said the plan is agreed and nothing counts yet; the same call again puts it right.
- A `securityPaths` pattern with a suffix (`**/*.pem`) does not refuse a folder at the plan, so the owner sees the folder as a whole one; the merge still refuses such a file in it.
- `plan` reads `origin/main` as last fetched. A newer list there counts at the merge, which refuses more: fetch before proposing, or a security path only the remote lists is refused, or, when an entry of `autoMerge.ownerPaths` holds it, shown without its mark and goes to the owner's press.
- A line in another form (`Owner path:`, `**Owner paths:**`) names nothing, so the pull request goes to the owner's press.
- A path with a comma, a backtick or `*` cannot be agreed alone, only by its folder.
- `plan` reads the issue of an outside author without its hold; an edit after the agreement answers `taskChanged`.
- A line inside an HTML comment of several lines is read as the line, though GitHub hides it: the bot shows its paths before the agreement.

## A question of a task

When the task needs a decision or a secret, or `round` refused: commit what is done and send it with `push N`, then `ask N "<what is done, what blocks, your recommendation>" "<option>" ...` with up to four options under 60 characters each, written as if the owner had forgotten the task: the background of the task, the source of the conflict, the essence of the decision and each option with the result of choosing it, the recommended one first and ending with `(recommended)`, no internal name left unexplained (see Questions for the owner in references/quality.md).

Do not wait for the answer; the row comes back as to do once the owner answers.

A wait for an action only the owner can take (trust a folder, sign in, give a code, take a token from BotFather) is such a question too: `ask N` with an option that says the action is done, so the card stands in Waiting for owner and the bot shows it. Blocked is only for a wait on another issue, named with `depend`, or on another project; a card in Blocked sends the owner nothing.

When `ask` prints `"retry":true`, the question is on the issue, but it did not reach the bot or its card did not move: call the same `ask` again later, which repeats neither the comment nor the question.

Without `retry` and with `the service refused what was sent`, the same call is refused again until its cause is fixed. When the reason names a field, change that text and keep the English question and the title of `--new`: another English question is another comment, and after `--new` another question or title is another issue, so then close the first one. When it names the token or the address (401, 404), fix that and call the same `ask` again.

Write the question and the options in English for the issue and in Russian for the bot (`--ru-question`, `--ru-option`, `--ru-title`); the Russian text is passed at run time and never committed.

## Corrections

The owner corrects the work in two ways: a message in this chat, which reaches you between steps, or a message to the bot, which `next` returns in `notes`. A note that starts with `#N` is about that task, and `next` has already posted it on the issue as the owner's note:

- If the agent working on the task now would do the wrong thing without it, stop that agent and start it again with the note; otherwise give the note to the task's next agent.

A note without a task number is about how you run the work: follow it from now on, and say in the chat in one line what you changed. When the owner asks to change a limit threshold, run `limit [5h|7d] <percent>` or `limit [5h|7d] reset`. In the bot the owner does it with `/limit 7d 70`, `/limit 30` or the buttons of `/limit`, which also shows what is left of each window and when it resets.

A message in this chat that answers an open question, one you asked or one `start` listed in `openQuestions`, is an answer and no correction: run `answered N "<the owner's words>"` before you act on it, or the question stays open for the next session. Its buttons stay in the bot, so the owner can still press one: `next` then reports that press with `before`. A press does not say which question it answers: once you have asked a new question on the same issue, typed words, or an option both questions have, count for the new one, so do not repeat an option of the old question in the new one.

`answered` is only for the open question of the issue. When the owner changes their mind in this chat about a question the chat has answered already, put the words on the issue with `comment N` and follow them: `answered` would close the open question of that issue with them, or refuse when there is none.
