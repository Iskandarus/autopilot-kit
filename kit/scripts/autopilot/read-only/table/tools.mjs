// The tools of a project that write it: formatters and fixers unless they only check, generators, and the commands that change its dependencies.

import { splitArgs, subcommandOf } from '../options.mjs';
import { literal } from '../scope.mjs';
import { PROGRAMS } from './programs.mjs';

const FORMAT = 'rewrites files';
const GENERATES = 'generates files';
const DEPENDENCIES = 'changes the dependencies';

const texts = (args) => args.map((word) => word.text);

/** A formatter that writes when given one of `writing`, shown as `shown`. */
const writesWith = (writing, shown, spec = {}) => (args, scope, label) => {
  if (splitArgs(args, spec).has(...writing)) scope.refuse(`${label} ${shown}`, FORMAT);
};

/** A formatter that writes unless given one of `checking`. */
const writesUnless = (checking) => (args, scope, label) => {
  if (!texts(args).some((text) => checking.includes(text.replace(/=.*$/, '')))) scope.refuse(label, FORMAT);
};

/** A program whose subcommands in `verbs` each write for `why`; `more` judges the rest. */
const verbs = (table, spec = {}, more = () => {}) => (args, scope, label) => {
  const [verb, ...rest] = subcommandOf(args, spec).filter((word, index) => index > 0 || !word.text.startsWith('+'));
  if (verb && Object.hasOwn(table, verb.text)) scope.refuse(`${label} ${verb.text}`, table[verb.text]);
  more(verb?.text, rest, scope, label);
};

const all = (names, why) => Object.fromEntries(names.map((name) => [name, why]));

const BUILD_RUNNER = (rest, scope) => {
  if (rest[0]?.text === 'build_runner' || rest[0]?.text.startsWith('build_runner:')) scope.refuse('build_runner', GENERATES);
};

function dartFormat(rest, scope, label) {
  const outputs = splitArgs(rest, { short: 'ol', long: ['output', 'line-length', 'indent', 'language-version', 'page-width'] }).values('o', 'output');
  if (!outputs.some((word) => ['none', 'show', 'json'].includes(word.text))) scope.refuse(`${label} format`, FORMAT);
}

function pub(verb, rest, scope, label) {
  const [inner, ...after] = verb === 'pub' ? rest : [];
  if (['get', 'add', 'remove', 'upgrade', 'downgrade', 'global', 'cache', 'unpack'].includes(inner?.text)) scope.refuse(`${label} pub ${inner.text}`, DEPENDENCIES);
  if (inner?.text === 'run') BUILD_RUNNER(after, scope);
}

function dartLike(verb, rest, scope, label) {
  if (verb === 'format') dartFormat(rest, scope, label);
  if (verb === 'fix' && texts(rest).includes('--apply')) scope.refuse(`${label} fix --apply`, FORMAT);
  if (verb === 'run') BUILD_RUNNER(rest, scope);
  pub(verb, rest, scope, label);
}

const runner = (names) => (verb, rest, scope) => {
  if (names.includes(verb)) PROGRAMS.npx(rest, scope);
};

const NPM_DEPENDENCIES = ['install', 'i', 'in', 'ins', 'inst', 'insta', 'instal', 'isnt', 'isnta', 'isntal', 'isntall', 'add', 'ci', 'clean-install', 'ic', 'install-clean', 'isntall-clean', 'install-ci-test', 'cit', 'install-test', 'it', 'uninstall', 'un', 'unlink', 'remove', 'rm', 'r', 'update', 'up', 'upgrade', 'udpate', 'link', 'ln', 'dedupe', 'ddp', 'prune', 'rebuild', 'rb', 'shrinkwrap'];

function npmMore(verb, rest, scope, label) {
  const first = rest.find((word) => !word.text.startsWith('-'))?.text;
  if (verb === 'audit' && first === 'fix') scope.refuse(`${label} audit fix`, DEPENDENCIES);
  if (verb === 'pkg' && ['set', 'delete', 'fix'].includes(first)) scope.refuse(`${label} pkg ${first}`, DEPENDENCIES);
  if (verb === 'version' && first) scope.refuse(`${label} version`, DEPENDENCIES);
  if (verb === 'pack' && !texts(rest).includes('--dry-run')) {
    const folder = splitArgs(rest, { long: ['pack-destination'] }).values('pack-destination')[0];
    scope.write(`${label} pack`, folder ? scope.inside(folder) : literal('*.tgz'));
  }
  runner(['exec', 'x'])(verb, rest, scope);
}

function bun(args, scope, label) {
  const parsed = splitArgs(args, { leading: true });
  const inline = parsed.options.find((option) => ['e', 'eval', 'p', 'print'].includes(option.name));
  if (inline) scope.refuse(`${label} -${inline.name.length > 1 ? '-' : ''}${inline.name}`, 'runs code given inline');
  verbs({ ...all(['install', 'i', 'add', 'a', 'remove', 'rm', 'update', 'link', 'unlink'], DEPENDENCIES), ...all(['create', 'init', 'c'], GENERATES) }, {}, runner(['x']))(args, scope, label);
}

function cargoMore(verb, rest, scope, label) {
  if (verb === 'fmt' && !texts(rest).includes('--check')) scope.refuse(`${label} fmt`, FORMAT);
  if (verb === 'clippy' && texts(rest).includes('--fix')) scope.refuse(`${label} clippy --fix`, FORMAT);
}

const nested = (table) => (verb, rest, scope, label) => {
  const inner = rest.find((word) => !word.text.startsWith('-'))?.text;
  if (table[verb]?.includes(inner)) scope.refuse(`${label} ${verb} ${inner}`, DEPENDENCIES);
};

function goMore(verb, rest, scope, label) {
  nested({ mod: ['tidy', 'vendor', 'init', 'edit'], work: ['init', 'use', 'edit', 'sync', 'vendor'] })(verb, rest, scope, label);
}

function uvMore(verb, rest, scope, label) {
  nested({ pip: ['install', 'uninstall', 'sync', 'compile'], tool: ['install', 'upgrade'] })(verb, rest, scope, label);
  if (verb === 'run') scope.judge(splitArgs(rest, { short: 'p', long: ['with', 'python', 'project', 'directory', 'package', 'extra', 'group'], leading: true }).operands, scope);
}

function poetryMore(verb, rest, scope) {
  if (verb === 'run' && rest.length > 0) scope.judge(rest, scope);
}

function bundleMore(verb, rest, scope, label) {
  if (verb === undefined) scope.refuse(label, DEPENDENCIES);
  if (verb === 'exec' && rest.length > 0) scope.judge(rest, scope);
}

function yarnMore(verb, rest, scope, label) {
  if (verb === undefined) scope.refuse(label, DEPENDENCIES);
  runner(['dlx', 'exec'])(verb, rest, scope);
}

function denoMore(verb, rest, scope, label) {
  if (verb === 'fmt' && !texts(rest).includes('--check')) scope.refuse(`${label} fmt`, FORMAT);
  if (verb === 'lint' && texts(rest).includes('--fix')) scope.refuse(`${label} lint --fix`, FORMAT);
}

function fixing(names, shown) {
  return (verb, rest, scope, label) => {
    if (names.includes(verb) && texts(rest).some((text) => ['--write', '--apply', '--apply-unsafe', '--fix', '--unsafe'].includes(text))) scope.refuse(`${label} ${verb} ${shown}`, FORMAT);
  };
}

function ruffMore(verb, rest, scope, label) {
  if (verb === 'format' && !texts(rest).some((text) => text === '--check' || text === '--diff')) scope.refuse(`${label} format`, FORMAT);
  if (texts(rest).includes('--fix') || verb === '--fix') scope.refuse(`${label} --fix`, FORMAT);
}

const TERRAFORM_STATE = ['apply', 'destroy', 'import', 'refresh', 'taint', 'untaint'];

function terraform(args, scope, label) {
  const [verb, inner] = subcommandOf(args).map((word) => word.text);
  if (verb === 'fmt' && !texts(args).some((text) => /^-{1,2}check(=true)?$/.test(text))) scope.refuse(`${label} fmt`, FORMAT);
  if (verb === 'init' || verb === 'get') scope.refuse(`${label} ${verb}`, DEPENDENCIES);
  if (TERRAFORM_STATE.includes(verb) || (verb === 'state' && ['rm', 'mv', 'push', 'replace-provider'].includes(inner))) scope.refuse(`${label} ${verb}`, 'changes the state');
  const chdir = texts(args).map((text) => /^-{1,2}chdir=(.+)$/.exec(text)?.[1]).find(Boolean);
  const base = chdir ? scope.folder(literal(chdir)) : scope.cwd;
  for (const text of texts(args)) {
    const out = /^-{1,2}(?:out|state-out|backup)=(.+)$/.exec(text);
    if (out) scope.write(label, literal(out[1]), base);
  }
}

function tsc(args, scope, label) {
  if (!texts(args).some((text) => /^-{1,2}(noEmit|help|version|showConfig)$/i.test(text))) scope.refuse(label, GENERATES);
}

const generator = () => (args, scope, label) => scope.refuse(label, GENERATES);

const PUB_VERBS = { create: GENERATES, 'gen-l10n': GENERATES, compile: GENERATES, build: GENERATES, clean: 'deletes build files' };

export const TOOLS = {
  prettier: writesWith(['write', 'w'], '--write'),
  eslint: (args, scope, label) => {
    const parsed = splitArgs(args, { short: 'ocf', long: ['output-file', 'config', 'format', 'ext', 'rule', 'plugin', 'parser'] });
    if (parsed.has('fix')) scope.refuse(`${label} --fix`, FORMAT);
    for (const word of parsed.values('o', 'output-file')) scope.write(label, word);
  },
  stylelint: writesWith(['fix'], '--fix'),
  standard: writesWith(['fix'], '--fix'),
  xo: writesWith(['fix'], '--fix'),
  rubocop: writesWith(['a', 'A', 'autocorrect', 'auto-correct', 'autocorrect-all', 'auto-correct-all', 'x', 'fix-layout'], '--autocorrect'),
  autopep8: writesWith(['i', 'in-place'], '--in-place'),
  yapf: writesWith(['i', 'in-place'], '--in-place'),
  'clang-format': writesWith(['i'], '-i'),
  shfmt: writesWith(['w', 'write'], '--write'),
  gofmt: writesWith(['w'], '-w'),
  goimports: writesWith(['w'], '-w'),
  black: writesUnless(['--check', '--diff']),
  isort: writesUnless(['--check', '--check-only', '-c', '--diff', '--df']),
  rustfmt: writesUnless(['--check']),
  swiftformat: writesUnless(['--lint', '--dryrun']),
  'swift-format': verbs({}, {}, (verb, rest, scope, label) => {
    if (verb === 'format' && texts(rest).some((text) => text === '-i' || text === '--in-place')) scope.refuse(`${label} format -i`, FORMAT);
  }),
  biome: verbs({}, {}, fixing(['format', 'lint', 'check', 'migrate'], '--write')),
  ruff: verbs({}, {}, ruffMore),
  dprint: verbs({ fmt: FORMAT }),
  tsc,
  terraform,
  dart: verbs(PUB_VERBS, {}, dartLike),
  flutter: verbs(PUB_VERBS, {}, dartLike),
  pub: (args, scope, label) => pub('pub', args, scope, label),
  npm: verbs({ ...all(NPM_DEPENDENCIES, DEPENDENCIES), init: GENERATES, create: GENERATES }, { short: 'Cw', long: ['prefix', 'workspace', 'registry', 'cache', 'userconfig', 'globalconfig', 'loglevel', 'tag', 'otp', 'scope'] }, npmMore),
  pnpm: verbs({ ...all(['install', 'i', 'add', 'remove', 'rm', 'un', 'uninstall', 'update', 'up', 'upgrade', 'link', 'ln', 'unlink', 'import', 'dedupe', 'prune', 'fetch', 'rebuild', 'rb', 'patch-commit'], DEPENDENCIES), ...all(['init', 'create', 'pack'], GENERATES) }, { short: 'CF', long: ['dir', 'filter', 'reporter', 'loglevel'] }, runner(['dlx', 'exec'])),
  yarn: verbs({ ...all(['install', 'add', 'remove', 'upgrade', 'up', 'upgrade-interactive', 'link', 'unlink', 'dedupe', 'import', 'set'], DEPENDENCIES), ...all(['init', 'create', 'pack'], GENERATES) }, { long: ['cwd'] }, yarnMore),
  bun,
  pip: verbs(all(['install', 'uninstall', 'download', 'wheel'], DEPENDENCIES), { long: ['python', 'log', 'proxy', 'cache-dir'] }),
  pip3: verbs(all(['install', 'uninstall', 'download', 'wheel'], DEPENDENCIES), { long: ['python', 'log', 'proxy', 'cache-dir'] }),
  uv: verbs({ ...all(['add', 'remove', 'sync', 'lock', 'venv'], DEPENDENCIES), init: GENERATES }, { long: ['directory', 'project', 'python'] }, uvMore),
  poetry: verbs({ ...all(['add', 'remove', 'install', 'update', 'lock', 'sync'], DEPENDENCIES), ...all(['init', 'new'], GENERATES) }, {}, poetryMore),
  cargo: verbs({ ...all(['add', 'remove', 'rm', 'update', 'install', 'uninstall', 'generate-lockfile', 'vendor'], DEPENDENCIES), ...all(['new', 'init'], GENERATES), fix: FORMAT }, { short: 'Z', long: ['manifest-path', 'config', 'color'] }, cargoMore),
  go: verbs({ ...all(['get', 'install'], DEPENDENCIES), generate: GENERATES, fmt: FORMAT }, { short: 'C' }, goMore),
  gem: verbs(all(['install', 'i', 'uninstall', 'update'], DEPENDENCIES)),
  bundle: verbs(all(['install', 'update', 'add', 'remove', 'lock', 'init', 'binstubs', 'cache', 'clean'], DEPENDENCIES), { long: ['gemfile'] }, bundleMore),
  bundler: verbs(all(['install', 'update', 'add', 'remove', 'lock', 'init', 'binstubs', 'cache', 'clean'], DEPENDENCIES), { long: ['gemfile'] }, bundleMore),
  deno: verbs({ eval: 'runs code given inline', ...all(['install', 'add', 'remove', 'uninstall'], DEPENDENCIES), ...all(['compile', 'init'], GENERATES) }, {}, denoMore),
  mix: verbs({ ...all(['deps.get', 'deps.update', 'deps.unlock', 'deps.clean'], DEPENDENCIES), new: GENERATES }, {}, (verb, rest, scope, label) => {
    if (verb === 'format' && !texts(rest).some((text) => text === '--check-formatted' || text === '--dry-run')) scope.refuse(`${label} format`, FORMAT);
  }),
  protoc: generator(),
  cookiecutter: generator(),
  yo: generator(),
  'openapi-generator': verbs({ generate: GENERATES }),
  'openapi-generator-cli': verbs({ generate: GENERATES }),
  'swagger-codegen': verbs({ generate: GENERATES }),
  prisma: verbs({ generate: GENERATES, migrate: GENERATES, db: GENERATES, init: GENERATES }),
  rails: verbs(all(['generate', 'g', 'new', 'destroy', 'd'], GENERATES)),
  'django-admin': verbs(all(['startproject', 'startapp', 'makemessages', 'compilemessages', 'makemigrations'], GENERATES)),
  ng: verbs(all(['generate', 'g', 'new', 'n', 'add'], GENERATES)),
  nest: verbs(all(['generate', 'g', 'new', 'n', 'add'], GENERATES)),
};
