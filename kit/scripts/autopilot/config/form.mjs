// The form section of the project's configuration: the limits, the exemptions with their reasons and the owners of the folders the form check applies.

import { list, object, refuse, text, whole } from './fields.mjs';

export const FORM_RULES = ['non-ascii', 'task-ref', 'file-length', 'folder-size', 'docs-extension'];

const EXTENSION = /^\.[a-z0-9]+$/;

function exemption(value, field) {
  object(value, field, ['rules', 'path', 'name', 'exact', 'reason']);
  if ((value.path === undefined) === (value.name === undefined)) refuse(field, 'must hold either a path or a name');
  const rules = list(value.rules, `${field}.rules`, (rule, at) => {
    if (!FORM_RULES.includes(rule)) refuse(at, `must be one of ${FORM_RULES.join(', ')}`);
    return rule;
  });
  if (value.name !== undefined) {
    try {
      new RegExp(text(value.name, `${field}.name`));
    } catch {
      refuse(`${field}.name`, 'is not a regular expression');
    }
  }
  if (value.exact !== undefined && typeof value.exact !== 'boolean') refuse(`${field}.exact`, 'must be true or false');
  return {
    rules,
    path: value.path === undefined ? undefined : text(value.path, `${field}.path`),
    name: value.name === undefined ? undefined : new RegExp(value.name),
    exact: value.exact === true,
    reason: text(value.reason, `${field}.reason`),
  };
}

function owner(value, field) {
  object(value, field, ['prefix', 'owner']);
  return { prefix: text(value.prefix, `${field}.prefix`), owner: text(value.owner, `${field}.owner`) };
}

function docs(value) {
  object(value, 'form.docs', ['folder', 'forbiddenExtensions', 'neverExempt']);
  const extensions = (items, field) => list(items, field, (item, at) => text(item, at, EXTENSION), { empty: true });
  return {
    folder: text(value.folder, 'form.docs.folder'),
    forbiddenExtensions: extensions(value.forbiddenExtensions, 'form.docs.forbiddenExtensions'),
    neverExempt: extensions(value.neverExempt ?? [], 'form.docs.neverExempt'),
  };
}

export function formSection(value) {
  object(value, 'form', ['maxCodePoint', 'maxFileLines', 'maxFilesPerFolder', 'docs', 'exemptions', 'owners', 'otherOwner']);
  return {
    maxCodePoint: whole(value.maxCodePoint, 'form.maxCodePoint'),
    maxFileLines: whole(value.maxFileLines, 'form.maxFileLines'),
    maxFilesPerFolder: whole(value.maxFilesPerFolder, 'form.maxFilesPerFolder'),
    docs: docs(value.docs),
    exemptions: list(value.exemptions, 'form.exemptions', exemption, { empty: true }),
    owners: list(value.owners, 'form.owners', owner, { empty: true }),
    otherOwner: text(value.otherOwner, 'form.otherOwner'),
  };
}
