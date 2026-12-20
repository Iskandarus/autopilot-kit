// Applies the form section of the configuration to a file: its exemption, its owner and whether docs/ may hold it.

const LOCK_FILE = 'autopilot-kit.lock.json';
const BUILT_IN_LOCK = { rules: ['file-length'], path: LOCK_FILE, exact: true, reason: 'the kit writes one line per kit file into it' };

export function exemptionOf(form, file, rule) {
  if (rule === 'file-length' && file === LOCK_FILE) return BUILT_IN_LOCK;
  const name = file.slice(file.lastIndexOf('/') + 1);
  return form.exemptions.find((item) => {
    if (!item.rules.includes(rule)) return false;
    if (item.name) return item.name.test(name);
    if (item.exact) return file === item.path;
    return item.path.endsWith('/') ? file.startsWith(item.path) : file === item.path;
  });
}

export function ownerOf(form, file) {
  const match = form.owners.find(({ prefix }) => file.startsWith(prefix));
  return match ? match.owner : form.otherOwner;
}

export function extensionOf(file) {
  const dot = file.lastIndexOf('.');
  const slash = file.lastIndexOf('/');
  return dot > slash ? file.slice(dot).toLowerCase() : '';
}

export function forbiddenDocsExtension(form, file) {
  if (!file.startsWith(form.docs.folder)) return false;
  const ext = extensionOf(file);
  if (!form.docs.forbiddenExtensions.includes(ext)) return false;
  return form.docs.neverExempt.includes(ext) || !exemptionOf(form, file, 'docs-extension');
}
