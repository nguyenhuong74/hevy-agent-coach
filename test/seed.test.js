import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSeedWorkouts,
  matchTemplate,
  seedEnabled,
} from '../src/seed.js';
import { server } from '../server.js';

const TEMPLATES = [
  { id: 'T-bench-db', title: 'Bench Press (Dumbbell)' },
  { id: 'T-bench', title: 'Bench Press (Barbell)' },
  { id: 'T-ohp', title: 'Overhead Press (Barbell)' },
  { id: 'T-tri', title: 'Triceps Pushdown' },
  { id: 'T-row', title: 'Bent Over Row (Barbell)' },
  { id: 'T-lat', title: 'Lat Pulldown (Cable)' },
  { id: 'T-squat-smith', title: 'Squat (Smith Machine)' },
  { id: 'T-squat', title: 'Squat (Barbell)' },
];

test('seed gate: only SEED_MODE=1 enables it', () => {
  assert.equal(seedEnabled({}), false);
  assert.equal(seedEnabled({ SEED_MODE: '0' }), false);
  assert.equal(seedEnabled({ SEED_MODE: 'true' }), false);
  assert.equal(seedEnabled({ SEED_MODE: '1' }), true);
});

test('seed route is 404 without SEED_MODE / session', async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/seed`, {
      method: 'POST',
    });
    assert.equal(res.status, 404);
  } finally {
    server.close();
  }
});

test('seed UI: button gated on status.seed + connected, posts /seed', async () => {
  await new Promise((resolve) => server.listen(0, resolve));
  const prev = process.env.SEED_MODE;
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    delete process.env.SEED_MODE;
    let health = await (await fetch(`${base}/healthz`)).json();
    assert.equal(health.seed, false);
    let status = await (await fetch(`${base}/api/status`)).json();
    assert.equal(status.seed, false);

    process.env.SEED_MODE = '1';
    health = await (await fetch(`${base}/healthz`)).json();
    assert.equal(health.seed, true);
    status = await (await fetch(`${base}/api/status`)).json();
    assert.equal(status.seed, true);
    assert.equal(status.connected, false);
    // Route still 404 until a session is connected.
    const res = await fetch(`${base}/seed`, { method: 'POST' });
    assert.equal(res.status, 404);

    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /Seed sample workouts \(test account\)/);
    assert.match(html, /status\.connected[\s\S]*status\.seed/);
    assert.match(html, /fetch\('\/seed', \{ method: 'POST' \}\)/);
    assert.match(html, /seed-result/);
  } finally {
    if (prev === undefined) delete process.env.SEED_MODE;
    else process.env.SEED_MODE = prev;
    server.close();
  }
});

test('template matching prefers barbell variants over lookalikes', () => {
  assert.equal(
    matchTemplate(TEMPLATES, ['Bench Press (Barbell)', 'Bench Press']).id,
    'T-bench',
  );
  assert.equal(
    matchTemplate(TEMPLATES, ['Squat (Barbell)', 'Squat']).id,
    'T-squat',
  );
  assert.equal(matchTemplate(TEMPLATES, ['Deadlift (Barbell)']), null);
});

test('seed payloads: 12 workouts over ~5 weeks, POST /v1/workouts shape', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  const { payloads, missing } = buildSeedWorkouts(TEMPLATES, now);
  assert.deepEqual(missing, []);
  assert.equal(payloads.length, 12);

  const starts = payloads.map((p) => new Date(p.workout.start_time));
  assert.ok(starts.every((d) => d < now), 'all workouts in the past');
  const spanDays = (starts.at(-1) - starts[0]) / 86_400_000;
  assert.ok(spanDays >= 28 && spanDays <= 35, `span ${spanDays} days`);

  for (const { workout } of payloads) {
    assert.ok(workout.title.length > 0);
    assert.ok(new Date(workout.end_time) > new Date(workout.start_time));
    assert.ok(workout.exercises.length > 0);
    for (const exercise of workout.exercises) {
      assert.match(exercise.exercise_template_id, /^T-/);
      for (const set of exercise.sets) {
        assert.equal(set.type, 'normal');
        assert.ok(set.weight_kg > 0 && set.reps > 0);
      }
    }
  }
});

test('seed story: bench stuck at 60 kg, legs rare in last 28 days', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  const { payloads } = buildSeedWorkouts(TEMPLATES, now);
  const benchSessions = payloads.filter((p) =>
    p.workout.exercises.some((e) => e.exercise_template_id === 'T-bench'),
  );
  assert.ok(benchSessions.length >= 5);
  for (const { workout } of benchSessions) {
    const bench = workout.exercises.find(
      (e) => e.exercise_template_id === 'T-bench',
    );
    assert.ok(bench.sets.every((s) => s.weight_kg === 60));
  }
  const recentLegs = payloads.filter(
    (p) =>
      new Date(p.workout.start_time) > new Date(now - 28 * 86_400_000) &&
      p.workout.exercises.some((e) => e.exercise_template_id === 'T-squat'),
  );
  assert.equal(recentLegs.length, 1);
});

test('missing template aborts before creating anything', () => {
  const withoutSquat = TEMPLATES.filter((t) => !t.title.startsWith('Squat'));
  const { payloads, missing } = buildSeedWorkouts(withoutSquat);
  assert.deepEqual(payloads, []);
  assert.deepEqual(missing, ['Squat (Barbell)']);
});
