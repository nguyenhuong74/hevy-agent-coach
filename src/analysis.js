// Pure training analysis: no I/O, no SDK. Input is normalized Hevy workout
// data; output is explainable insights plus a proposed next routine payload.
//
// Normalized workout: { id, title, startTime (ISO), exercises: [
//   { templateId, title, muscleGroup, sets: [{ weightKg, reps, type }] } ] }

const DAY = 24 * 60 * 60 * 1000;

export function epley1Rm(weightKg, reps) {
  if (!weightKg || !reps) return 0;
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

function workingSets(exercise) {
  return (exercise.sets ?? []).filter(
    (s) => s.type !== 'warmup' && s.weightKg > 0 && s.reps > 0,
  );
}

export function exerciseHistory(workouts) {
  const byTemplate = new Map();
  const sorted = [...workouts].sort(
    (a, b) => new Date(a.startTime) - new Date(b.startTime),
  );
  for (const workout of sorted) {
    for (const exercise of workout.exercises ?? []) {
      const sets = workingSets(exercise);
      if (!sets.length) continue;
      const top = sets.reduce((best, s) =>
        epley1Rm(s.weightKg, s.reps) > epley1Rm(best.weightKg, best.reps) ? s : best,
      );
      const entry = {
        date: workout.startTime,
        topWeightKg: top.weightKg,
        topReps: top.reps,
        est1Rm: Math.round(epley1Rm(top.weightKg, top.reps) * 10) / 10,
        volumeKg: Math.round(
          sets.reduce((sum, s) => sum + s.weightKg * s.reps, 0),
        ),
        setCount: sets.length,
      };
      if (!byTemplate.has(exercise.templateId)) {
        byTemplate.set(exercise.templateId, {
          templateId: exercise.templateId,
          title: exercise.title,
          muscleGroup: exercise.muscleGroup ?? 'other',
          sessions: [],
        });
      }
      byTemplate.get(exercise.templateId).sessions.push(entry);
    }
  }
  return [...byTemplate.values()];
}

// A lift is plateaued when estimated 1RM has not improved by more than 1%
// across at least 3 sessions spanning at least 14 days.
export function detectPlateaus(histories) {
  const plateaus = [];
  for (const h of histories) {
    const s = h.sessions;
    if (s.length < 3) continue;
    const recent = s.slice(-4);
    const spanDays =
      (new Date(recent.at(-1).date) - new Date(recent[0].date)) / DAY;
    if (spanDays < 14) continue;
    const best = Math.max(...recent.map((x) => x.est1Rm));
    const first = recent[0].est1Rm;
    if (best <= first * 1.01) {
      plateaus.push({
        templateId: h.templateId,
        title: h.title,
        muscleGroup: h.muscleGroup,
        sessionsChecked: recent.length,
        spanDays: Math.round(spanDays),
        est1Rm: recent.at(-1).est1Rm,
        topWeightKg: recent.at(-1).topWeightKg,
        topReps: recent.at(-1).topReps,
        reason: `Estimated 1RM stuck at ~${recent.at(-1).est1Rm} kg across ${recent.length} sessions over ${Math.round(spanDays)} days.`,
      });
    }
  }
  return plateaus;
}

const PUSH = new Set(['chest', 'shoulders', 'triceps']);
const PULL = new Set(['back', 'biceps', 'lats', 'traps']);
const LEGS = new Set(['quadriceps', 'hamstrings', 'glutes', 'calves', 'legs']);

export function muscleBalance(workouts, now = new Date()) {
  const cutoff = new Date(now).getTime() - 28 * DAY;
  const volume = { push: 0, pull: 0, legs: 0, other: 0 };
  const sets = { push: 0, pull: 0, legs: 0, other: 0 };
  for (const workout of workouts) {
    if (new Date(workout.startTime).getTime() < cutoff) continue;
    for (const exercise of workout.exercises ?? []) {
      const group = PUSH.has(exercise.muscleGroup)
        ? 'push'
        : PULL.has(exercise.muscleGroup)
          ? 'pull'
          : LEGS.has(exercise.muscleGroup)
            ? 'legs'
            : 'other';
      for (const s of workingSets(exercise)) {
        volume[group] += s.weightKg * s.reps;
        sets[group] += 1;
      }
    }
  }
  const insights = [];
  if (volume.push > 0 && volume.pull > 0) {
    const ratio = volume.push / volume.pull;
    if (ratio > 1.4 || ratio < 0.7) {
      insights.push({
        kind: 'push-pull-imbalance',
        pushPullRatio: Math.round(ratio * 100) / 100,
        reason:
          ratio > 1.4
            ? `Push volume is ${ratio.toFixed(2)}x pull volume over 28 days; shoulders and posture usually pay for that.`
            : `Pull volume is ${(1 / ratio).toFixed(2)}x push volume over 28 days.`,
      });
    }
  }
  const totalSets = sets.push + sets.pull + sets.legs;
  if (totalSets >= 20 && sets.legs / totalSets < 0.15) {
    insights.push({
      kind: 'legs-neglected',
      legSetShare: Math.round((sets.legs / totalSets) * 100),
      reason: `Only ${Math.round((sets.legs / totalSets) * 100)}% of working sets in 28 days trained legs.`,
    });
  }
  return { volume, sets, insights };
}

export function consistency(workouts, now = new Date()) {
  const nowMs = new Date(now).getTime();
  const weeks = [0, 0, 0, 0];
  for (const workout of workouts) {
    const ageDays = (nowMs - new Date(workout.startTime).getTime()) / DAY;
    if (ageDays < 0 || ageDays >= 28) continue;
    weeks[3 - Math.floor(ageDays / 7)] += 1;
  }
  const activeWeeks = weeks.filter((w) => w > 0).length;
  const avg = weeks.reduce((a, b) => a + b, 0) / 4;
  const lastWorkout = workouts.length
    ? workouts.reduce((a, b) =>
        new Date(a.startTime) > new Date(b.startTime) ? a : b,
      )
    : null;
  const daysSinceLast = lastWorkout
    ? Math.floor((nowMs - new Date(lastWorkout.startTime).getTime()) / DAY)
    : null;
  const insights = [];
  if (activeWeeks < 4 && workouts.length >= 4) {
    insights.push({
      kind: 'inconsistent-weeks',
      weeks,
      reason: `Trained in ${activeWeeks} of the last 4 weeks (${weeks.join(', ')} sessions per week).`,
    });
  }
  if (daysSinceLast !== null && daysSinceLast >= 7) {
    insights.push({
      kind: 'long-gap',
      daysSinceLast,
      reason: `${daysSinceLast} days since the last logged workout.`,
    });
  }
  return { weeks, avgPerWeek: Math.round(avg * 10) / 10, daysSinceLast, insights };
}

function roundToPlate(kg) {
  return Math.round(kg / 2.5) * 2.5;
}

// Build the next-session routine from the most recent workout, applying
// double progression: hit the top of the rep range on every set -> add
// weight; plateaued lift -> deload 10% and rebuild; otherwise repeat and
// chase one more rep. Every change carries its reason.
export function proposeNextRoutine(workouts, plateaus = []) {
  if (!workouts.length) return null;
  const last = [...workouts].sort(
    (a, b) => new Date(b.startTime) - new Date(a.startTime),
  )[0];
  const plateauIds = new Set(plateaus.map((p) => p.templateId));
  const exercises = [];
  const explanations = [];
  for (const exercise of last.exercises ?? []) {
    const sets = workingSets(exercise);
    if (!sets.length) continue;
    const weight = Math.max(...sets.map((s) => s.weightKg));
    const minReps = Math.min(...sets.map((s) => s.reps));
    const maxReps = Math.max(...sets.map((s) => s.reps));
    let nextWeight = weight;
    let repTarget = `${minReps}-${maxReps}`;
    let why;
    if (plateauIds.has(exercise.templateId)) {
      nextWeight = roundToPlate(weight * 0.9);
      why = `${exercise.title}: plateaued, deload 10% to ${nextWeight} kg and rebuild with clean reps.`;
    } else if (minReps >= 10) {
      nextWeight = roundToPlate(weight + (weight >= 60 ? 5 : 2.5));
      repTarget = '6-8';
      why = `${exercise.title}: every set reached ${minReps}+ reps at ${weight} kg, add weight to ${nextWeight} kg.`;
    } else {
      why = `${exercise.title}: hold ${weight} kg and beat ${minReps} reps on the weakest set.`;
    }
    explanations.push(why);
    exercises.push({
      exercise_template_id: exercise.templateId,
      title: exercise.title,
      repTarget,
      sets: sets.map(() => ({
        type: 'normal',
        weight_kg: nextWeight,
        reps: Number(repTarget.split('-')[0]),
      })),
    });
  }
  return {
    title: `Agent Coach — next session (after ${last.title || 'last workout'})`,
    basedOnWorkoutId: last.id,
    exercises,
    explanations,
  };
}

// Shape accepted by POST /v1/routines (routine wrapper). Kept separate so
// the UI can show the exact payload before the user approves the write.
export function routinePayload(proposal) {
  return {
    routine: {
      title: proposal.title,
      exercises: proposal.exercises.map((e) => ({
        exercise_template_id: e.exercise_template_id,
        sets: e.sets,
      })),
    },
  };
}

export function analyse(workouts, now = new Date()) {
  const histories = exerciseHistory(workouts);
  const plateaus = detectPlateaus(histories);
  const balance = muscleBalance(workouts, now);
  const rhythm = consistency(workouts, now);
  const proposal = proposeNextRoutine(workouts, plateaus);
  return {
    workoutCount: workouts.length,
    plateaus,
    balance,
    consistency: rhythm,
    proposal,
    payload: proposal ? routinePayload(proposal) : null,
  };
}
