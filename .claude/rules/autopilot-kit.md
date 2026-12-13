# Kit files

A file listed in `autopilot-kit.lock.json` is a kit file: the autopilot kit wrote it, and an update compares it with the hash in the lock and refuses when it differs. A project never edits or removes a kit file. A change a project needs in a kit file is one of two things:

- a kit task: the change is made in the kit, the same for every project, and reaches the project with a kit tag;
- the project's task: the behaviour moves out of the kit into the project's own files, and the kit file stays as the kit ships it.

Editing a kit file in the project is neither, and the next update refuses over it.

`.autopilot/` is the kit's run state, not a kit file: git ignores it through the project's `.gitignore`, and nobody commits it or deletes a file in it by hand.
