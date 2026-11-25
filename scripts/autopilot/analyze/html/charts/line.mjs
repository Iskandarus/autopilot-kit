// The line chart of the limits over time: inline SVG with labelled axes, a legend, and a title and a description listing the points.

import { text } from '../../../service/texts.mjs';
import { dateTimeOf, escape } from '../format.mjs';
import { limitSeries } from './series.mjs';

const WIDTH = 360;
const HEIGHT = 250;
const LEFT = 46;
const RIGHT = 350;
const TOP = 12;
const BOTTOM = 182;
const TOP_VALUE = 100;
const GRID = [0, 50, 100];
const MARKED = 16;
const SPAN_FALLBACK = 1;
const DATE_END = 10;
const DAY_START = 5;

const day = (iso) => String(iso).slice(DAY_START, DATE_END);
const yOf = (value) => BOTTOM - (Math.min(Math.max(value, 0), TOP_VALUE) / TOP_VALUE) * (BOTTOM - TOP);
const round = (value) => Math.round(value * 10) / 10;

function scales(all) {
  const times = all.map((entry) => Date.parse(entry.at));
  const from = Math.min(...times);
  const span = Math.max(Math.max(...times) - from, SPAN_FALLBACK);
  const flat = Math.max(...times) === from;
  return (at) => (flat ? (LEFT + RIGHT) / 2 : LEFT + ((Date.parse(at) - from) / span) * (RIGHT - LEFT));
}

function lineOf(points, xOf, { index, label }) {
  const placed = points.map((entry) => ({ x: round(xOf(entry.at)), y: round(yOf(entry.value)) }));
  const listing = points.map((entry) => `${dateTimeOf(entry.at)}: ${round(entry.value)}%`).join('; ');
  const line = `<polyline class="line l${index}" points="${placed.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none"><title>${escape(`${label}: ${listing}`)}</title></polyline>`;
  const shown = placed.length <= MARKED ? placed : [placed.at(-1)];
  return line + shown.map((p) => `<circle class="dot${index}" cx="${p.x}" cy="${p.y}" r="4"/>`).join('');
}

function axes(first, last) {
  const grid = GRID.map((value) => `<line class="grid" x1="${LEFT}" x2="${RIGHT}" y1="${yOf(value)}" y2="${yOf(value)}"/><text class="val" x="${LEFT - 6}" y="${yOf(value) + 5}" text-anchor="end">${value}%</text>`).join('');
  const dates = first === last
    ? `<text class="val" x="${(LEFT + RIGHT) / 2}" y="${BOTTOM + 24}" text-anchor="middle">${escape(day(first))}</text>`
    : `<text class="val" x="${LEFT}" y="${BOTTOM + 24}">${escape(day(first))}</text><text class="val" x="${RIGHT}" y="${BOTTOM + 24}" text-anchor="end">${escape(day(last))}</text>`;
  return grid + dates;
}

function legend(entries) {
  return entries.map(({ index, label }, at) => {
    const x = LEFT + at * 140;
    return `<line class="line l${index}" x1="${x}" x2="${x + 24}" y1="${HEIGHT - 12}" y2="${HEIGHT - 12}"/><text class="val" x="${x + 30}" y="${HEIGHT - 6}">${escape(label)}</text>`;
  }).join('');
}

export function lineChart(metrics) {
  const { source, weekly, fiveHour } = limitSeries(metrics);
  const all = [...weekly, ...fiveHour].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const title = text(source === 'samples' ? 'reportChartLimits' : 'reportChartLimitsSessions');
  const series = [{ index: 1, label: text('reportSeriesWeek'), points: weekly }, { index: 2, label: text('reportSeries5h'), points: fiveHour }].filter((entry) => entry.points.length > 0);
  const listing = series.map((entry) => `${entry.label}: ${entry.points.map((p) => `${dateTimeOf(p.at)} ${round(p.value)}%`).join(', ')}`).join('. ');
  const body = all.length === 0
    ? `<text class="lbl" x="0" y="24">${escape(text('reportNoData'))}</text>`
    : axes(all[0].at, all.at(-1).at) + series.map((entry) => lineOf(entry.points, scales(all), entry)).join('') + legend(series);
  const svg = `<svg class="chart lines" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="limits-t limits-d"><title id="limits-t">${escape(title)}</title><desc id="limits-d">${escape(listing || text('reportNoData'))}</desc>${body}</svg>`;
  return `<figure class="card"><figcaption>${escape(title)}</figcaption>${svg}</figure>`;
}
