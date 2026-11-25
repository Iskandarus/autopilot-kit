// The live feed of a session: header, the Lead's work as it streams, footer. Writes plain lines, cut to the terminal (the Lead's text wrapped) and coloured only on a terminal.

import { createLines } from './lines.mjs';
import { leadLabel } from '../session/model.mjs';
import { masker } from './mask.mjs';
import { wrapTo } from './wrap.mjs';

const ELLIPSIS = '...';
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
const COLORS = { header: '1;36', footer: '1;36', agent: '35', tool: '2', text: '' };
const INDENT = { tool: '  ', agent: '  ', text: '', header: '', footer: '' };

export function cutTo(text, columns) {
  if (!Number.isInteger(columns) || columns <= ELLIPSIS.length) return text;
  const chars = Array.from(text);
  return chars.length <= columns ? text : `${chars.slice(0, columns - ELLIPSIS.length).join('')}${ELLIPSIS}`;
}

export const silentFeed = { header() {}, event() {}, footer() {} };

export function createFeed({ out, env = process.env }) {
  const mask = masker(env);
  const linesOf = createLines();
  const colored = Boolean(out.isTTY) && !env.NO_COLOR;
  const columns = out.isTTY ? out.columns : undefined;
  const print = (kind, text) => {
    const masked = mask(`${INDENT[kind]}${text.replace(CONTROL, '')}`);
    const color = COLORS[kind];
    const lines = kind === 'text' ? wrapTo(masked, columns) : [cutTo(masked, columns)];
    lines.forEach((line) => out.write(`${colored && color ? `\x1b[${color}m${line}\x1b[0m` : line}\n`));
  };
  const guarded = (action) => {
    try {
      action();
    } catch {
      return;
    }
  };
  return {
    header({ number, id, batch, kind, model = null }) {
      guarded(() => print('header', `== session ${number} | ${id} | batch ${batch ?? 'by size'} | ${kind} | lead ${leadLabel(model)} ==`));
    },
    event(entry) {
      guarded(() => linesOf(entry).forEach(({ kind, text }) => print(kind, text)));
    },
    footer({ number, minutes, status, next }) {
      guarded(() => print('footer', `== session ${number} ended after ${minutes} min | ${status} | ${next} ==`));
    },
  };
}

export function nextStep(session) {
  if (session.byHand) return `cut: ${session.why}; waiting for the owner`;
  if (session.cut) return `cut: ${session.why}`;
  if (session.closing.status === 'batch_done') return 'next session';
  return session.closing.status === 'nothing_left' ? 'waiting' : 'stopped';
}
