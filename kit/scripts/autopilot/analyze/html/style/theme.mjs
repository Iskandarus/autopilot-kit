// The colour variables of the report: a light and a dark theme chosen by prefers-color-scheme.

const LIGHT = '--bg:#f4f5f7;--card:#ffffff;--text:#1a1c20;--muted:#4f555e;--line:#d5d8de;--warn:#8a4b00;--link:#0b57d0;--chip:#e8ebf0;--chipon:#1d4ed8;--chipontext:#ffffff;--sel:#e6efff;--ok:#15803d;--caution:#b45309;--bad:#b91c1c;--idle:#6b7280;--s1:#1d4ed8;--s2:#0f766e;--s3:#b45309;--s4:#7e22ce';
const DARK = '--bg:#101216;--card:#1a1d23;--text:#e9ebef;--muted:#a7adb7;--line:#343943;--warn:#f0b35c;--link:#8ab4ff;--chip:#2a2f38;--chipon:#6ea8fe;--chipontext:#101216;--sel:#22304a;--ok:#4ade80;--caution:#fbbf24;--bad:#f87171;--idle:#9ca3af;--s1:#6ea8fe;--s2:#2dd4bf;--s3:#fbbf24;--s4:#c4a1ff';

export const THEME = [`:root{${LIGHT};color-scheme:light dark}`, `@media (prefers-color-scheme: dark){:root{${DARK}}}`].join('\n');
