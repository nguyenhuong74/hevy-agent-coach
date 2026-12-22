// Deterministic sample data for demo mode and tests. Clearly synthetic:
// the UI labels it "Sample data" and it never touches a real account.

function session(daysAgo, title, exercises) {
  const date = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return {
    id: `sample-${daysAgo}-${title.replace(/\s+/g, '-').toLowerCase()}`,
    title,
    startTime: date.toISOString(),
    exercises: exercises.map(([templateId, name, muscleGroup, sets]) => ({
      templateId,
      title: name,
      muscleGroup,
      sets: sets.map(([weightKg, reps]) => ({ weightKg, reps, type: 'normal' })),
    })),
  };
}

export function sampleWorkouts() {
  return [
    session(26, 'Push A', [
      ['bench-press', 'Bench Press (Barbell)', 'chest', [[60, 8], [60, 7], [60, 6]]],
      ['overhead-press', 'Overhead Press (Barbell)', 'shoulders', [[35, 8], [35, 7]]],
      ['triceps-pushdown', 'Triceps Pushdown', 'triceps', [[25, 12], [25, 11]]],
    ]),
    session(24, 'Pull A', [
      ['barbell-row', 'Bent Over Row (Barbell)', 'back', [[55, 9], [55, 8], [55, 8]]],
      ['lat-pulldown', 'Lat Pulldown (Cable)', 'lats', [[50, 10], [50, 9]]],
    ]),
    session(19, 'Push A', [
      ['bench-press', 'Bench Press (Barbell)', 'chest', [[60, 8], [60, 8], [60, 6]]],
      ['overhead-press', 'Overhead Press (Barbell)', 'shoulders', [[35, 9], [35, 8]]],
      ['triceps-pushdown', 'Triceps Pushdown', 'triceps', [[25, 12], [25, 12]]],
    ]),
    session(17, 'Pull A', [
      ['barbell-row', 'Bent Over Row (Barbell)', 'back', [[57.5, 9], [57.5, 8], [57.5, 7]]],
      ['lat-pulldown', 'Lat Pulldown (Cable)', 'lats', [[52.5, 10], [52.5, 9]]],
    ]),
    session(12, 'Push A', [
      ['bench-press', 'Bench Press (Barbell)', 'chest', [[60, 8], [60, 7], [60, 7]]],
      ['overhead-press', 'Overhead Press (Barbell)', 'shoulders', [[37.5, 8], [37.5, 7]]],
      ['triceps-pushdown', 'Triceps Pushdown', 'triceps', [[27.5, 11], [27.5, 10]]],
    ]),
    session(10, 'Legs (rare)', [
      ['squat', 'Squat (Barbell)', 'quadriceps', [[80, 6], [80, 5]]],
    ]),
    session(5, 'Push A', [
      ['bench-press', 'Bench Press (Barbell)', 'chest', [[60, 8], [60, 8], [60, 6]]],
      ['overhead-press', 'Overhead Press (Barbell)', 'shoulders', [[37.5, 10], [37.5, 10]]],
      ['triceps-pushdown', 'Triceps Pushdown', 'triceps', [[27.5, 12], [27.5, 11]]],
    ]),
    session(2, 'Pull A', [
      ['barbell-row', 'Bent Over Row (Barbell)', 'back', [[60, 8], [60, 8], [60, 7]]],
      ['lat-pulldown', 'Lat Pulldown (Cable)', 'lats', [[55, 10], [55, 9]]],
      ['bench-press', 'Bench Press (Barbell)', 'chest', [[60, 8], [60, 7], [60, 6]]],
    ]),
  ];
}
