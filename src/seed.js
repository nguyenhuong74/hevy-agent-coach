// Seed data for TEST accounts only (screenshots, end-to-end checks).
//
// This exists because a brand-new Hevy account has no history for the
// agent to analyse. It is never part of the product flow: the /seed
// route only exists when SEED_MODE=1 is set on a throwaway deployment
// whose OAuth app carries the extra modify-workout scope. The real
// app keeps its three narrow scopes and never sets SEED_MODE.

export function seedEnabled(env = process.env) {
  return env.SEED_MODE === '1';
}

// Exercise lookup by name against the live template library
// (read-exercise). Candidate titles are tried in order; exact title
// matches win, then a contains match that avoids lookalike variants
// (dumbbell/machine/smith/incline...) unless explicitly requested.
const EXERCISES = {
  bench: ['Bench Press (Barbell)', 'Barbell Bench Press', 'Bench Press'],
  overheadPress: [
    'Overhead Press (Barbell)',
    'Barbell Overhead Press',
    'Overhead Press',
  ],
  tricepsPushdown: [
    'Triceps Pushdown',
    'Triceps Pushdown (Cable)',
    'Cable Triceps Pushdown',
    'Triceps Rope Pushdown',
  ],
  row: ['Bent Over Row (Barbell)', 'Barbell Bent Over Row', 'Bent Over Row'],
  latPulldown: ['Lat Pulldown (Cable)', 'Lat Pulldown', 'Cable Lat Pulldown'],
  squat: ['Squat (Barbell)', 'Barbell Squat', 'Squat'],
};

const VARIANT_WORDS = [
  'dumbbell',
  'machine',
  'smith',
  'incline',
  'decline',
  'close grip',
  'seated',
  'single arm',
  'one arm',
];

export function matchTemplate(templates, candidates) {
  const titled = templates.filter((t) => t?.id && t?.title);
  for (const candidate of candidates) {
    const wanted = candidate.toLowerCase();
    const exact = titled.find((t) => t.title.toLowerCase() === wanted);
    if (exact) return exact;
  }
  for (const candidate of candidates) {
    const wanted = candidate.toLowerCase();
    const fuzzy = titled.find((t) => {
      const title = t.title.toLowerCase();
      if (!title.includes(wanted)) return false;
      return !VARIANT_WORDS.some(
        (word) => title.includes(word) && !wanted.includes(word),
      );
    });
    if (fuzzy) return fuzzy;
  }
  return null;
}

export function resolveSeedTemplates(templates) {
  const resolved = {};
  const missing = [];
  for (const [key, candidates] of Object.entries(EXERCISES)) {
    const template = matchTemplate(templates, candidates);
    if (template) resolved[key] = template;
    else missing.push(candidates[0]);
  }
  return { resolved, missing };
}

const sets = (...pairs) =>
  pairs.map(([weight_kg, reps]) => ({ type: 'normal', weight_kg, reps }));

// ~5 weeks, push-heavy: bench stuck at 60 kg (plateau), pull lighter,
// legs rare (one session inside the last 28 days). Mirrors the demo
// sample data so screenshots and analysis tell the same story.
function plan() {
  const push = (benchReps, ohpKg, ohpReps, triKg, triReps) => [
    ['bench', sets(...benchReps.map((reps) => [60, reps]))],
    ['overheadPress', sets(...ohpReps.map((reps) => [ohpKg, reps]))],
    ['tricepsPushdown', sets(...triReps.map((reps) => [triKg, reps]))],
  ];
  const pull = (rowKg, rowReps, latKg, latReps, benchFinisher = false) => {
    const exercises = [
      ['row', sets(...rowReps.map((reps) => [rowKg, reps]))],
      ['latPulldown', sets(...latReps.map((reps) => [latKg, reps]))],
    ];
    if (benchFinisher) {
      exercises.push(['bench', sets([60, 8], [60, 7], [60, 6])]);
    }
    return exercises;
  };
  const legs = (squatKg, reps) => [
    ['squat', sets(...reps.map((r) => [squatKg, r]))],
  ];

  return [
    [32, 'Legs', legs(77.5, [6, 5])],
    [30, 'Push A', push([8, 7, 6], 35, [8, 7], 25, [12, 11])],
    [28, 'Pull A', pull(55, [9, 8, 8], 50, [10, 9])],
    [25, 'Push A', push([8, 8, 6], 35, [9, 8], 25, [12, 12])],
    [23, 'Pull A', pull(57.5, [9, 8, 7], 52.5, [10, 9])],
    [20, 'Legs (rare)', legs(80, [6, 5])],
    [18, 'Push A', push([8, 7, 7], 37.5, [8, 7], 27.5, [11, 10])],
    [16, 'Pull A', pull(57.5, [9, 8, 8], 52.5, [10, 10])],
    [13, 'Push A', push([8, 8, 6], 37.5, [9, 8], 27.5, [12, 11])],
    [11, 'Pull A', pull(60, [8, 8, 7], 55, [10, 9])],
    [7, 'Push A', push([8, 7, 6], 37.5, [10, 10], 27.5, [12, 12])],
    [3, 'Pull A', pull(60, [8, 8, 7], 55, [10, 9], true)],
  ];
}

// Build POST /v1/workouts payloads. Returns { payloads, missing }:
// when a template cannot be resolved, payloads is empty so the caller
// can abort before creating anything partial.
export function buildSeedWorkouts(templates, now = new Date()) {
  const { resolved, missing } = resolveSeedTemplates(templates);
  if (missing.length > 0) return { payloads: [], missing };

  const payloads = plan().map(([daysAgo, title, exercises]) => {
    const start = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return {
      workout: {
        title,
        description: 'Seeded test data for Hevy Agent Coach screenshots.',
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        exercises: exercises.map(([key, exerciseSets]) => ({
          exercise_template_id: resolved[key].id,
          sets: exerciseSets,
        })),
      },
    };
  });
  return { payloads, missing };
}
