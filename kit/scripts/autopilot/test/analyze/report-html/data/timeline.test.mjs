import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timelineOf } from '../../../../analyze/html/timeline.mjs';
import { A, B, C, fixture } from '../support.mjs';

const pick = ({ date, time, durationMin, end, used7d, handedTasks }) => ({ date, time, durationMin, end, used7d, handedTasks });

test('TC-run-report-glance-07 the timeline runs from the latest session to the first, each with its agents and the loose ones last', () => {
  const metrics = fixture();

  const timeline = timelineOf(metrics);

  assert.deepEqual(timeline.map((entry) => entry.id), [C, B, A, null]);
  assert.deepEqual(pick(timeline[0]), { date: '2026-10-31', time: '09:10', durationMin: 50, end: 'stopped', used7d: 40, handedTasks: ['7401'] });
  const [k1] = timeline[2].agents;
  assert.deepEqual([k1.id, k1.role, k1.model, k1.runShare, k1.tokens], ['k1', 'ops', 'claude-sonnet-5-5', 0.3, 50000]);
  assert.deepEqual(timeline[1].agents.map((agent) => agent.id), ['z0']);
  assert.deepEqual(timeline[0].agents.map((agent) => agent.id), ['k2']);
  assert.deepEqual(timeline[3].agents.map((agent) => agent.id), ['n1']);
  assert.equal(timeline.flatMap((entry) => entry.agents).length, metrics.agentContexts.length);
});

test('TC-run-report-glance-07 a run with no agent outside a session has no loose group', () => {
  const metrics = fixture({ agentContexts: fixture().agentContexts.filter((agent) => agent.session !== null) });

  assert.deepEqual(timelineOf(metrics).map((entry) => entry.id), [C, B, A]);
});
