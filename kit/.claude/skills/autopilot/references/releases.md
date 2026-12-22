# Releases

The rules the Lead follows for the releases of every project. A release is whatever the project calls one: a git tag, a build sent to a store, a deploy. The project names its way in `release.way` of `autopilot.config.json`, and the kit assumes no git tag. The section `release` is optional: `tellNumber` (true or false, default true), `askBeforeRelease` (true or false, default true) and `way` (text, default null).

## Plan the next release right after a release

Right after a release, plan the next one when there is an open task for it. With no open task nothing is planned until one comes: plan again when the first task is filed.

The Lead plans it alone and does not ask the owner to agree to the plan. It picks the theme, the list of tasks, about when the release comes, and leaves about a fifth of the time free for faults. It makes the milestone with `milestone --create <title> [--description <theme>] [--due YYYY-MM-DD]` and marks each task of the list with `milestone <issue> <title>`, so the owner sees on the board what goes into the nearest release. A task filed later that belongs to the release gets the milestone when it is filed.

A release plan needs no agreement of the owner, while the plan of a feature does, before any of its work is merged without the owner's press: see `kit/docs/workflow/autopilot/auto-merge.md` in the repository the kit was installed from (`source` in `autopilot-kit.lock.json`), at the tag the lock names.

## The number

The Lead also chooses the number, by the project's rule for numbers, and uses it as the title of the milestone. `milestone --create` tells the owner the number and the date in the bot, unless `release.tellNumber` is false; a project whose owner does not want the notice sets it so. The answer holds `told: true`, or `told: false` with `toldReason` when the service did not take the notice: the milestone is made in both cases, so say it in the chat and go on.

## The owner's yes

When every issue of the release is closed, `start` and `next` name its milestone in `releaseReady: [{number, title, url, issues, ask, way}]`, once for each count of its closed issues; `releaseReadyNotRead` holds the first line of the refusal when the list could not be read, and is no reason to stop.

- With `ask: true` (`release.askBeforeRelease`, the default) tell the owner in the bot that the tasks of the release are done and ask whether to release now, with `ask <task> ...` or a plain notice that waits for the answer; release only on the owner's yes.
- With `ask: false` release by `way` without asking; the milestone is still named, so the Lead notices it.
- With `way` null ask the owner once how the project releases and propose to write the answer into `release.way`; release nothing until it is known.

Known limit: a milestone is named once per count, recorded before the Lead acts, so a session cut between `next` and its question, or a milestone reopened and closed at the same count, is not named again, and a state folder that cannot be written names it at every call; deleting `.autopilot/release-ready.json` has it named again.

Once the release is done, plan the next one as above.

## The release task

A project may file a task for the release itself. That task carries no milestone: it is the release and not a task of it, so the milestone empties, and `releaseReady` names it, when the tasks of the release are done. A project that releases with no task needs nothing more.
