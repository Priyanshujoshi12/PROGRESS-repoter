export interface WorkoutDocument {
  date: string;
  exercise: string;
  sets: WorkoutSet[];
}

interface WorkoutSet {
  reps: number;
  weightKg: number;
  durationMinutes: number;
  distanceKm: number;
}

function validWorkoutSet(value: unknown): value is WorkoutSet {
  if (!value || typeof value !== 'object') return false;
  const set = value as Record<string, unknown>;
  const validNumber = (number: unknown, max: number): number is number =>
    typeof number === 'number' && Number.isFinite(number) && number >= 0 && number <= max;
  return validNumber(set.reps, 1000) && Number.isInteger(set.reps) &&
    validNumber(set.weightKg, 1500) &&
    validNumber(set.durationMinutes, 1440) &&
    validNumber(set.distanceKm, 1000) &&
    (set.reps > 0 || set.weightKg > 0 || set.durationMinutes > 0 || set.distanceKm > 0);
}

function validWorkout(value: unknown): value is WorkoutDocument {
  if (!value || typeof value !== 'object') return false;
  const workout = value as Record<string, unknown>;
  return typeof workout.exercise === 'string' && workout.exercise.length > 0 && workout.exercise.length <= 80 &&
    typeof workout.date === 'string' &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/.test(workout.date) &&
    Number.isFinite(Date.parse(workout.date)) &&
    Array.isArray(workout.sets) && workout.sets.length > 0 && workout.sets.length <= 30 &&
    workout.sets.every(validWorkoutSet);
}

export interface GroupStats {
  sessionsTotal: number;
  activeDays: number;
  streakDays: number;
  weeklySessions: number;
  weeklyActiveDays: number;
  monthlySessions: number;
  monthlyActiveDays: number;
  recordsTotal: number;
  weeklyRecords: number;
  monthlyRecords: number;
}

function dayKeyInTimeZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (!year || !month || !day) throw new Error('Could not calculate the local workout date.');
  return `${year}-${month}-${day}`;
}

function addDays(dayKey: string, count: number) {
  const date = new Date(`${dayKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function normalizeTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return timeZone;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    console.warn('Invalid profile time zone; using UTC for group summaries.', timeZone);
    return 'UTC';
  }
}

export function calculateStats(workouts: WorkoutDocument[], now = new Date(), requestedTimeZone = 'UTC'): GroupStats {
  const timeZone = normalizeTimeZone(requestedTimeZone);
  const completed = workouts.filter(validWorkout).filter((workout) => new Date(workout.date) <= now).sort((a, b) => a.date.localeCompare(b.date));
  const dayKeyForWorkout = (workout: WorkoutDocument) => dayKeyInTimeZone(new Date(workout.date), timeZone);
  const dayKeys = [...new Set(completed.map(dayKeyForWorkout))].sort();
  const activeDays = new Set(dayKeys);
  const currentDay = dayKeyInTimeZone(now, timeZone);
  const yesterday = addDays(currentDay, -1);
  let cursor = activeDays.has(currentDay) ? currentDay : yesterday;
  let streakDays = 0;
  while (activeDays.has(cursor)) {
    streakDays++;
    cursor = addDays(cursor, -1);
  }

  const currentDate = new Date(`${currentDay}T00:00:00.000Z`);
  const weekStart = addDays(currentDay, -((currentDate.getUTCDay() + 6) % 7));
  const monthStart = `${currentDay.slice(0, 7)}-01`;
  const weekly = completed.filter((workout) => dayKeyForWorkout(workout) >= weekStart);
  const monthly = completed.filter((workout) => dayKeyForWorkout(workout) >= monthStart);
  const setsByExercise = new Map<string, WorkoutSet[]>();
  for (const workout of completed) {
    const sets = setsByExercise.get(workout.exercise) || [];
    sets.push(...workout.sets);
    setsByExercise.set(workout.exercise, sets);
  }
  const metricByExercise = new Map<string, keyof WorkoutSet>();
  for (const [exercise, sets] of setsByExercise) {
    metricByExercise.set(exercise, sets.some((set) => set.weightKg) ? 'weightKg' : sets.some((set) => set.distanceKm) ? 'distanceKm' : sets.some((set) => set.durationMinutes) ? 'durationMinutes' : 'reps');
  }
  const bestByExercise = new Map<string, number>();
  let recordsTotal = 0;
  let weeklyRecords = 0;
  let monthlyRecords = 0;
  for (const workout of completed) {
    const metric = metricByExercise.get(workout.exercise) || 'reps';
    const value = Math.max(...workout.sets.map((set) => set[metric]));
    const previousBest = bestByExercise.get(workout.exercise) || 0;
    if (value > previousBest) {
      recordsTotal++;
      const workoutDay = dayKeyForWorkout(workout);
      if (workoutDay >= weekStart) weeklyRecords++;
      if (workoutDay >= monthStart) monthlyRecords++;
      bestByExercise.set(workout.exercise, value);
    }
  }
  return {
    sessionsTotal: completed.length,
    activeDays: activeDays.size,
    streakDays,
    weeklySessions: weekly.length,
    weeklyActiveDays: new Set(weekly.map(dayKeyForWorkout)).size,
    monthlySessions: monthly.length,
    monthlyActiveDays: new Set(monthly.map(dayKeyForWorkout)).size,
    recordsTotal,
    weeklyRecords,
    monthlyRecords,
  };
}
