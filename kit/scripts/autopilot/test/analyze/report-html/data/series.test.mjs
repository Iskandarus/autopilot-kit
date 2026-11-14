import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limitSeries } from '../../../../analyze/html/charts/series.mjs';
import { fixture, withoutLimits } from '../support.mjs';

const values = (series) => series.map((point) => point.value);

test('TC-run-report-glance-13 the weekly and the 5-hour series follow the samples in time order and keep the drop of a reset', () => {
  const shuffled = fixture();
  shuffled.limitSamples = [...shuffled.limitSamples].reverse();

  for (const metrics of [fixture(), shuffled]) {
    const { weekly, fiveHour, source } = limitSeries(metrics);
    assert.equal(source, 'samples');
    assert.deepEqual(values(weekly), [10, 25, 30, 5]);
    assert.deepEqual(values(fiveHour), [20, 60, 15, 10]);
  }
});

test('TC-run-report-glance-13 with no samples the weekly series has one point per session at its end and no 5-hour series', () => {
  const { weekly, fiveHour, source } = limitSeries(withoutLimits());

  assert.equal(source, 'sessions');
  assert.deepEqual(fiveHour, []);
  assert.deepEqual(weekly, []);
  const withUse = limitSeries({ ...withoutLimits(), sessions: fixture().sessions });
  assert.deepEqual(withUse.weekly.map((point) => [point.at, point.value]), [
    ['2026-10-18T20:23:00.000Z', 30],
    ['2026-10-19T08:45:00.000Z', 12],
    ['2026-10-31T10:00:00.000Z', 40],
  ]);
});
