// What a command is judged against: the project's root, the open folders, the folder it runs in, its dialect, whether its stdin is a program and whether CDPATH may move a cd.

import { driveRelative, hostForm, opensTo, shown } from './paths.mjs';
import { Refused, redirect, refused, writes } from './reasons.mjs';

/** A target the command takes at run time, so it counts as outside. */
export const RUN_TIME = { kind: 'word', text: 'files named at run time', raw: 'files named at run time', dynamic: true, glob: false, quoted: false, subs: [] };

/** A literal word, for targets the guard makes up such as the folder an archive unpacks into. */
export const literal = (text) => ({ kind: 'word', text, raw: text, dynamic: false, glob: false, quoted: false, subs: [] });

/** `read` judges a command text and `judge` one command's words, each in the scope it is given. */
export class Scope {
  constructor({ place, root, folders, cwd, dialect = 'bash', fed = false, cdpath = false, read, judge }) {
    Object.assign(this, { place, root, folders, cwd, dialect, fed, cdpath, read, judge });
  }

  with(changes) {
    return new Scope({ ...this, ...changes });
  }

  opens(word, base = this.cwd) {
    return !word.dynamic && opensTo(this.place, base, word.text, this.folders);
  }

  show(word, base = this.cwd) {
    return word.dynamic ? word.raw : shown(this.place, this.root, base, word.text);
  }

  /** Refuses a command that writes `word`, unless it lands inside an open folder. */
  write(command, word, base = this.cwd) {
    if (!this.opens(word, base)) throw new Refused(writes(command, this.show(word, base)));
  }

  redirect(word) {
    if (!this.opens(word)) throw new Refused(redirect(this.show(word)));
  }

  refuse(command, why) {
    throw new Refused(refused(command, why));
  }

  /** The folder `word` names from this one, or null when it cannot be known. */
  folder(word, base = this.cwd) {
    const target = hostForm(this.place, word.text);
    if (word.dynamic || driveRelative(this.place, target)) return null;
    if (this.place.path.isAbsolute(target)) return this.place.path.resolve(target);
    return base === null ? null : this.place.path.resolve(base, target);
  }

  /** A word that names `name` inside the folder `word` names, for writes whose file names come at run time. */
  inside(word, name = '*') {
    return word.dynamic ? word : literal(`${word.text.replace(/[\\/]+$/, '')}/${name}`);
  }
}
