// Builds the lists, pipelines and commands of a bash command from its tokens; a token out of place makes the command unreadable.

import { Unreadable } from '../reasons.mjs';
import { lexBash } from './bash-lex.mjs';

const SEPARATORS = new Set([';', '&', '&&', '||', '\n']);
const CASE_ENDS = new Set([';;', ';&', ';;&']);
const OPENERS = new Set(['if', 'while', 'until']);
const PREFIXES = new Set(['!', 'then', 'else', 'elif', 'do']);
const CLOSERS = new Set(['fi', 'done']);

const isOp = (token, op) => token?.kind === 'op' && token.op === op;
const isWord = (token, text) => token?.kind === 'word' && !token.quoted && token.text === text;

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.at = 0;
    this.depth = 0;
  }

  peek(ahead = 0) {
    return this.tokens[this.at + ahead];
  }

  take() {
    return this.tokens[this.at++];
  }

  expect(check) {
    if (!check(this.peek())) throw new Unreadable();
    return this.take();
  }

  skipNewlines() {
    while (isOp(this.peek(), '\n')) this.at += 1;
  }

  list(stop) {
    const items = [];
    for (;;) {
      while (isOp(this.peek(), '\n') || isOp(this.peek(), ';')) this.at += 1;
      const next = this.peek();
      if (!next || stop(next)) return items;
      const conditional = this.depth > 0;
      const pipeline = this.pipeline();
      const after = this.peek();
      const sep = after?.kind === 'op' && SEPARATORS.has(after.op) ? this.take().op : null;
      items.push({ pipeline, sep, conditional: conditional || this.depth > 0 });
      if (sep === null) {
        const last = this.peek();
        if (last && !stop(last)) throw new Unreadable();
        return items;
      }
    }
  }

  pipeline() {
    const commands = [this.command()];
    while (isOp(this.peek(), '|') || isOp(this.peek(), '|&')) {
      this.at += 1;
      this.skipNewlines();
      commands.push(this.command());
    }
    return commands;
  }

  redirects() {
    const found = [];
    while (this.peek()?.kind === 'redirect') found.push(this.redirect(this.take()));
    return found;
  }

  redirect(token) {
    if (token.heredoc) return token;
    const target = this.expect((next) => next?.kind === 'word');
    return { ...token, target };
  }

  compound(kind, closing) {
    this.at += 1;
    const list = this.list(closing);
    this.expect(closing);
    return { kind, list, redirects: this.redirects() };
  }

  command() {
    const token = this.peek();
    if (!token) throw new Unreadable();
    if (isOp(token, '(')) return this.compound('subshell', (next) => isOp(next, ')'));
    if (token.kind === 'arith') {
      this.at += 1;
      return { kind: 'data', words: [], redirects: this.redirects() };
    }
    if (token.kind === 'word' && !token.quoted) {
      if (token.text === '{') return this.compound('group', (next) => isWord(next, '}'));
      if (token.text === '[[') return this.test();
      if (OPENERS.has(token.text) || PREFIXES.has(token.text)) return this.prefixed(OPENERS.has(token.text));
      if (CLOSERS.has(token.text)) {
        this.at += 1;
        this.depth = Math.max(0, this.depth - 1);
        return { kind: 'data', words: [], redirects: this.redirects() };
      }
      if (token.text === 'for' || token.text === 'select') return this.loopHead();
      if (token.text === 'case') return this.caseCommand();
      if (token.text === 'function') return this.functionKeyword();
      if (token.text === 'coproc') return this.coproc();
    }
    return this.simple();
  }

  prefixed(opens) {
    this.at += 1;
    if (opens) this.depth += 1;
    const next = this.peek();
    if (!next || (next.kind === 'op' && next.op !== '(')) return { kind: 'data', words: [], redirects: [] };
    return this.command();
  }

  test() {
    this.at += 1;
    const words = [];
    while (!isWord(this.peek(), ']]')) {
      const token = this.take();
      if (!token) throw new Unreadable();
      if (token.kind === 'word') words.push(token);
    }
    this.at += 1;
    return { kind: 'data', words, redirects: this.redirects() };
  }

  loopHead() {
    this.at += 1;
    this.depth += 1;
    const words = [];
    for (let token = this.peek(); token && token.kind !== 'op' && !(isWord(token, 'do') && words.length > 0); token = this.peek()) {
      if (token.kind === 'word') words.push(token);
      this.at += 1;
    }
    return { kind: 'data', words, redirects: [] };
  }

  caseCommand() {
    this.at += 1;
    const words = [this.expect((next) => next?.kind === 'word')];
    this.skipNewlines();
    this.expect((next) => isWord(next, 'in'));
    this.depth += 1;
    const list = [];
    for (;;) {
      while (isOp(this.peek(), '\n') || isOp(this.peek(), ';')) this.at += 1;
      if (isWord(this.peek(), 'esac')) break;
      if (isOp(this.peek(), '(')) this.at += 1;
      for (let token = this.peek(); token?.kind === 'word' || isOp(token, '|'); token = this.peek()) if (this.take().kind === 'word') words.push(token);
      this.expect((next) => isOp(next, ')'));
      list.push(...this.list((next) => (next.kind === 'op' && CASE_ENDS.has(next.op)) || isWord(next, 'esac')));
      if (this.peek()?.kind === 'op' && CASE_ENDS.has(this.peek().op)) this.at += 1;
    }
    this.at += 1;
    this.depth -= 1;
    return { kind: 'group', list, words, redirects: this.redirects() };
  }

  coproc() {
    this.at += 1;
    if (this.peek()?.kind === 'word' && (isOp(this.peek(1), '(') || isWord(this.peek(1), '{'))) this.at += 1;
    return { kind: 'subshell', list: [{ pipeline: [this.command()], sep: null, conditional: false }], redirects: [] };
  }

  functionKeyword() {
    this.at += 1;
    this.expect((next) => next?.kind === 'word');
    if (isOp(this.peek(), '(')) {
      this.at += 1;
      this.expect((next) => isOp(next, ')'));
    }
    return this.functionBody();
  }

  functionBody() {
    this.skipNewlines();
    this.depth += 1;
    const body = this.command();
    this.depth -= 1;
    return body;
  }

  simple() {
    const words = [];
    const redirects = [];
    for (let token = this.peek(); token; token = this.peek()) {
      if (token.kind === 'word') words.push(this.take());
      else if (token.kind === 'redirect') redirects.push(this.redirect(this.take()));
      else if (isOp(token, '(') && words.length === 1 && isOp(this.peek(1), ')')) {
        this.at += 2;
        return this.functionBody();
      } else break;
    }
    if (words.length === 0 && redirects.length === 0) throw new Unreadable();
    return { kind: 'simple', words, redirects };
  }
}

/** The list of a bash command: items of `{pipeline, sep, conditional}`, each pipeline a list of commands. */
export function parseBash(text) {
  const parser = new Parser(lexBash(text));
  const list = parser.list(() => false);
  if (parser.peek()) throw new Unreadable();
  return list;
}
