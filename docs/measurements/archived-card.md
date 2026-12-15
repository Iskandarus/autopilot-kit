# What GitHub answers to a write to an archived card

A write to the card of a project board that is archived always fails: the REST call answers HTTP 422 and the GraphQL call answers an error, and neither depends on which field is written. So the kit reads a card first and writes nothing to one that is archived. Both answers were measured on 2026-12-15 against the repository's own project board.

## What ran

The live check `kit/scripts/autopilot/live/github/archived-card.test.mjs` ran as `AUTOPILOT_LIVE_ARCHIVED=<issue> node --test kit/scripts/autopilot/live/github/archived-card.test.mjs`, with the number of a closed issue whose card stood in Done. It archives the card, tries to write the Status field in both ways the kit uses, un-archives the card and reads it again. The run took 16 seconds, with 1 test and 1 pass; the card was in Done, not archived, before and after.

## What GitHub answered

| Call | Exit code | Answer |
|---|---|---|
| `archiveProjectV2Item` (GraphQL) | 0 | the item, archived |
| REST PATCH of the item, the Status field | 1 | HTTP 422, `{"message":"This item is archived and cannot be updated","documentation_url":"https://docs.github.com/rest/projects/items#update-project-item-for-user","status":"422"}`; gh printed `gh: This item is archived and cannot be updated (HTTP 422)` |
| `gh project item-edit` (GraphQL `updateProjectV2ItemFieldValue`) | 1 | no HTTP status; gh printed `GraphQL: The item is archived and cannot be updated (updateProjectV2ItemFieldValue)` |
| `unarchiveProjectV2Item` (GraphQL) | 0 | a read afterwards showed the card not archived, in Done |

The two failed writes differ in their form: the REST one carries a status and a JSON body, the GraphQL one only a line on the error output. Both name the same cause in the same words, so a reader of either can tell an archived card from any other refusal.

## What follows for the kit

A retry cannot help and the cause is not a fault of the call, so a task that is finished must not stop on it. The finish step reads the card before it writes. A card that is archived is left as it stands, nothing is written to it, the issue is closed all the same, and the answer says `cardArchived` with the column the card was in. The ledger entry of the task carries the same key.

The fake board of the tests answers a write to an archived card with the same two texts as GitHub (`ARCHIVED_REST` and `ARCHIVED_GRAPHQL` in `test/support/board/fake-board.mjs`), so a test of a write that forgot to read first fails as the real call would, not silently.

A press of the owner that says the task goes on (a Merge that leaves its issue open, a Send back, an answer in the bot) brings an archived card out of the archive with `unarchiveProjectV2Item` before it moves it, and its entry says `cardUnarchived: true`; `status` and `begin` still leave an archived card as it is.

## Limits

One card and one repository were measured, and only the Status field was written. The answers are GitHub's today and could change in wording; the kit therefore reads the archived flag of the card and does not match on these texts.
