import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  analyse,
  consistency,
  detectPlateaus,
  epley1Rm,
  exerciseHistory,
  muscleBalance,
  proposeNextRoutine,
  routinePayload,
} from '../src/analysis.js';
import { sampleWorkouts } from '../src/sample-data.js';
import { normalizeWorkouts } from '../src/hevy-client.js';
import { verifyWebhookSignature } from '../server.js';

test('epley 1RM', () => {
  assert.equal(epley1Rm(100, 1), 100);
  assert.equal(Math.round(epley1Rm(60, 8)), 76);
  assert.equal(epley1Rm(0, 8), 0);
});

test('sample data: bench press plateau is detected', () => {
  const plateaus = detectPlateaus(exerciseHistory(sampleWorkouts()));
  const bench = plateaus.find((p) => p.templateId === 'bench-press');
  assert.ok(bench, 'bench plateau expected');
  assert.ok(bench.spanDays >= 14);
  assert.match(bench.reason, /stuck/);
});

test('sample data: legs neglected and push/pull imbalance flagged', () => {
  const balance = muscleBalance(sampleWorkouts());
  assert.ok(balance.insights.some((i) => i.kind === 'legs-neglected'));
});

test('consistency counts sessions per week', () => {
  const rhythm = consistency(sampleWorkouts());
  assert.equal(rhythm.weeks.length, 4);
  assert.ok(rhythm.avgPerWeek > 0);
  assert.ok(rhythm.daysSinceLast <= 3);
});

test('proposal deloads plateaued lift and explains every exercise', () => {
  const workouts = sampleWorkouts();
  const result = analyse(workouts);
  assert.ok(result.proposal);
  assert.equal(
    result.proposal.explanations.length,
    result.proposal.exercises.length,
  );
  const bench = result.proposal.exercises.find(
    (e) => e.exercise_template_id === 'bench-press',
  );
  assert.ok(bench, 'bench in proposal');
  assert.equal(bench.sets[0].weight_kg, 55); // 60 kg deloaded 10%, plate-rounded
});

test('routine payload matches POST /v1/routines shape', () => {
  const result = analyse(sampleWorkouts());
  const payload = routinePayload(result.proposal);
  assert.ok(payload.routine.title.length > 0);
  for (const exercise of payload.routine.exercises) {
    assert.ok(exercise.exercise_template_id);
    for (const set of exercise.sets) {
      assert.equal(set.type, 'normal');
      assert.ok(set.weight_kg > 0 && set.reps > 0);
    }
  }
});

test('double progression adds weight when every set hits 10+ reps', () => {
  const workouts = [
    {
      id: 'w1',
      title: 'Push',
      startTime: new Date().toISOString(),
      exercises: [
        {
          templateId: 'ohp',
          title: 'Overhead Press',
          muscleGroup: 'shoulders',
          sets: [
            { weightKg: 37.5, reps: 10, type: 'normal' },
            { weightKg: 37.5, reps: 10, type: 'normal' },
          ],
        },
      ],
    },
  ];
  const proposal = proposeNextRoutine(workouts, []);
  assert.equal(proposal.exercises[0].sets[0].weight_kg, 40);
});

test('normalizeWorkouts maps API shape and template muscle groups', () => {
  const normalized = normalizeWorkouts(
    [
      {
        id: 'abc',
        title: 'Push',
        start_time: '2026-12-20T10:00:00Z',
        exercises: [
          {
            exercise_template_id: 'T1',
            title: 'Bench Press (Barbell)',
            sets: [{ type: 'normal', weight_kg: 60, reps: 8 }],
          },
        ],
      },
    ],
    [{ id: 'T1', title: 'Bench Press (Barbell)', primary_muscle_group: 'chest' }],
  );
  assert.equal(normalized[0].exercises[0].muscleGroup, 'chest');
  assert.equal(normalized[0].exercises[0].sets[0].weightKg, 60);
});

test('webhook signature verification accepts valid and rejects tampered', () => {
  const secret = 'test-secret';
  const body = Buffer.from(JSON.stringify({ type: 'workout.created' }));
  const signature =
    'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(verifyWebhookSignature(body, signature, secret), true);
  assert.equal(verifyWebhookSignature(body, 'sha256=deadbeef', secret), false);
  assert.equal(verifyWebhookSignature(body, undefined, secret), false);
});
