# Kit files

A file listed in `autopilot-kit.lock.json` is a kit file: the autopilot kit wrote it, and an update compares it with the hash in the lock and refuses when it differs, unless its content is what a tag of the kit shipped at that path or the user allows it to be replaced. A project never edits or removes a kit file. A change a project needs in a kit file is one of two things:

- a kit task: the change is made in the kit, the same for every project, and reaches the project with a kit tag;
- the project's task: the behaviour moves out of the kit into the project's own files, and the kit file stays as the kit ships it.

Editing a kit file in the project is neither, and the next update refuses over it until the user allows it to replace the file.

A file in the way of an update that equals what a tag of the kit's source shipped at its path, line ends aside, holds no work of the project: the update replaces it without a question, committed or not, and names it with the tag (`equals what <tag> shipped`). When the tags cannot be read, the update says `not compared with the tags of <source>` and asks about every such file.

The option `--allow-replace` of the update is the user's permission. With it the update

- replaces a kit file edited in the project, puts back one removed there, removes an edited one the new tag drops, and replaces a file of the project at the path of a file new in the kit;
- always refuses, and changes nothing, over a file the project owns (`autopilot.config.json`, `CLAUDE.md`, `.mcp.json`, `.gitignore`, the project's agents, the files of the team's record and the files the configuration names) that the tag ships, a file with changes git does not hold whose content no tag shipped, and a folder or a symlink at the path.

Only the user gives this permission. An agent never adds `--allow-replace` by itself: it shows the user the files the update named and adds the option only after the user's yes to them.

`.autopilot/` is the kit's run state, not a kit file: git ignores it through the project's `.gitignore`, and nobody commits it or deletes a file in it by hand.
