const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateStats } = require('../lib/stats.js');

const set = (reps, weightKg = 0, durationMinutes = 0, distanceKm = 0) => ({
  reps, weightKg, durationMinutes, distanceKm,
});
const workout = (date, exercise, sets) => ({ date, exercise, sets });

test('calculates activity and personal-best counts by exercise-specific units', () => {
  const workouts = [
    workout('2026-12-01T10:00:00.000Z', 'Bench press', [set(8, 20)]),
    workout('2026-12-02T10:00:00.000Z', 'Bench press', [set(6, 25)]),
    workout('2026-12-02T11:00:00.000Z', 'Bench press', [set(12, 25)]),
    workout('2026-12-02T12:00:00.000Z', 'Push-ups', [set(10)]),
    workout('2026-12-03T10:00:00.000Z', 'Push-ups', [set(12)]),
    workout('2026-12-03T11:00:00.000Z', 'Running', [set(0, 0, 30, 2)]),
    workout('2026-12-04T10:00:00.000Z', 'Running', [set(0, 0, 30, 5)]),
  ];

  assert.deepEqual(calculateStats(workouts, new Date('2026-12-03T12:00:00.000Z')), {
    sessionsTotal: 6,
    activeDays: 3,
    streakDays: 3,
    weeklySessions: 6,
    weeklyActiveDays: 3,
    monthlySessions: 6,
    monthlyActiveDays: 3,
    recordsTotal: 5,
    weeklyRecords: 5,
    monthlyRecords: 5,
  });
});

test('returns zeroed summaries for users without workouts', () => {
  assert.deepEqual(calculateStats([], new Date('2026-12-03T12:00:00.000Z')), {
    sessionsTotal: 0,
    activeDays: 0,
    streakDays: 0,
    weeklySessions: 0,
    weeklyActiveDays: 0,
    monthlySessions: 0,
    monthlyActiveDays: 0,
    recordsTotal: 0,
    weeklyRecords: 0,
    monthlyRecords: 0,
  });
});

test('excludes malformed and future workouts from shared summaries', () => {
  const workouts = [
    workout('2026-12-03T11:00:00.000Z', 'Bench press', [set(-1, 2000)]),
    workout('2026-12-04T10:00:00.000Z', 'Bench press', [set(8, 25)]),
  ];

  assert.deepEqual(calculateStats(workouts, new Date('2026-12-03T12:00:00.000Z')), {
    sessionsTotal: 0,
    activeDays: 0,
    streakDays: 0,
    weeklySessions: 0,
    weeklyActiveDays: 0,
    monthlySessions: 0,
    monthlyActiveDays: 0,
    recordsTotal: 0,
    weeklyRecords: 0,
    monthlyRecords: 0,
  });
});

test('calculates streaks and reporting periods in the member time zone', () => {
  const workouts = [
    workout('2026-12-03T19:00:00.000Z', 'Squats', [set(8)]),
  ];

  assert.deepEqual(calculateStats(workouts, new Date('2026-12-03T20:00:00.000Z'), 'Asia/Kolkata'), {
    sessionsTotal: 1,
    activeDays: 1,
    streakDays: 1,
    weeklySessions: 1,
    weeklyActiveDays: 1,
    monthlySessions: 1,
    monthlyActiveDays: 1,
    recordsTotal: 1,
    weeklyRecords: 1,
    monthlyRecords: 1,
  });
});
