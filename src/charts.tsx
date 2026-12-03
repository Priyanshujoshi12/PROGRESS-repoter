import { useState } from 'react';
import { Activity, Zap } from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { Workout } from './types';
import { workoutDayKey } from './dates';

function dateLabel(value: string) {
  const date = value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function totalVolume(workout: Workout) {
  return workout.sets.reduce((sum, set) => sum + set.reps * set.weightKg, 0);
}

export function SessionChart({ data }: { data: { label: string; sessions: number }[] }) {
  return <ResponsiveContainer width="100%" height="100%">
    <AreaChart data={data} margin={{ top: 12, right: 6, bottom: 0, left: -20 }}>
      <defs><linearGradient id="sessionFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#92bb8d" stopOpacity={0.28} /><stop offset="100%" stopColor="#92bb8d" stopOpacity={0} /></linearGradient></defs>
      <CartesianGrid stroke="#28302b" vertical={false} />
      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#78817a', fontSize: 11 }} interval={1} />
      <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#78817a', fontSize: 11 }} />
      <Tooltip contentStyle={{ background: '#1b211d', border: '1px solid #313a33', borderRadius: 10, color: '#edf2ea' }} />
      <Area type="monotone" dataKey="sessions" stroke="#a5c99e" strokeWidth={2.5} fill="url(#sessionFill)" activeDot={{ r: 5, fill: '#a5c99e', stroke: '#1b211d', strokeWidth: 3 }} />
    </AreaChart>
  </ResponsiveContainer>;
}

export function TrendSection({ workouts, range, setRange, exercise, setExercise }: {
  workouts: Workout[];
  range: string;
  setRange: (range: string) => void;
  exercise: string;
  setExercise: (exercise: string) => void;
}) {
  const [metric, setMetric] = useState('');
  const cutoff = new Date();
  if (range === '7 days') cutoff.setDate(cutoff.getDate() - 7);
  else if (range === '30 days') cutoff.setDate(cutoff.getDate() - 30);
  else cutoff.setMonth(cutoff.getMonth() - (range === '3 months' ? 3 : range === '6 months' ? 6 : 12));
  const inRange = workouts.filter((item) => new Date(item.date) >= cutoff).sort((a, b) => a.date.localeCompare(b.date));
  const exercises = [...new Set(inRange.map((item) => item.exercise))];
  const selectedExercise = exercises.includes(exercise) ? exercise : exercises[0] || '';
  const exerciseWorkouts = inRange.filter((item) => item.exercise === selectedExercise);
  const sets = exerciseWorkouts.flatMap((item) => item.sets);
  const metrics = sets.some((set) => set.weightKg) ? ['Best weight', 'Training volume', 'Total reps'] : sets.some((set) => set.distanceKm) ? ['Distance', 'Duration', 'Total reps'] : sets.some((set) => set.durationMinutes) ? ['Duration', 'Total reps'] : ['Total reps'];
  const selectedMetric = metrics.includes(metric) ? metric : metrics[0];
  const performanceData = exerciseWorkouts.map((item) => {
    const values = item.sets;
    const value = selectedMetric === 'Best weight' ? Math.max(...values.map((set) => set.weightKg)) : selectedMetric === 'Training volume' ? totalVolume(item) : selectedMetric === 'Distance' ? values.reduce((sum, set) => sum + set.distanceKm, 0) : selectedMetric === 'Duration' ? values.reduce((sum, set) => sum + set.durationMinutes, 0) : values.reduce((sum, set) => sum + set.reps, 0);
    return { day: dateLabel(item.date), value: Math.round(value * 10) / 10 };
  }).filter((item) => item.value > 0);
  const rpeByDay = inRange.reduce<Record<string, number[]>>((acc, item) => {
    if (item.rpe !== null) (acc[workoutDayKey(item.date)] ||= []).push(item.rpe);
    return acc;
  }, {});
  const rpeData = Object.entries(rpeByDay).sort(([a], [b]) => a.localeCompare(b)).map(([day, values]) => ({
    day: dateLabel(day), value: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 10) / 10,
  }));
  const chartTooltip = { background: '#1b211d', border: '1px solid #313a33', borderRadius: 10, color: '#edf2ea' };
  return <section className="trend-section">
    <div className="trend-heading"><div><span className="section-kicker">PERFORMANCE & EFFORT</span><h3>Patterns over time</h3></div><div className="trend-ranges">{(['7 days', '30 days', '3 months', '6 months', '1 year'] as const).map((item) => <button key={item} className={range === item ? 'selected' : ''} onClick={() => setRange(item)}>{item}</button>)}</div></div>
    <div className="trend-grid">
      <section className="panel trend-panel"><div className="panel-heading"><div><span className="section-kicker">EXERCISE PROGRESS</span><h3>One movement at a time</h3></div></div><div className="trend-controls"><select aria-label="Select exercise" value={selectedExercise} onChange={(event) => setExercise(event.target.value)}>{exercises.map((item) => <option key={item}>{item}</option>)}</select>{metrics.length > 1 && <select aria-label="Select performance metric" value={selectedMetric} onChange={(event) => setMetric(event.target.value)}>{metrics.map((item) => <option key={item}>{item}</option>)}</select>}</div>
        {performanceData.length ? <div className="trend-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={performanceData} margin={{ top: 10, right: 7, bottom: 0, left: -18 }}><CartesianGrid stroke="#28302b" vertical={false} /><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#78817a', fontSize: 9 }} minTickGap={20} /><YAxis axisLine={false} tickLine={false} tick={{ fill: '#78817a', fontSize: 9 }} /><Tooltip contentStyle={chartTooltip} /><Line type="monotone" dataKey="value" name={selectedMetric} stroke="#a5c99e" strokeWidth={2.2} dot={{ r: 3, fill: '#a5c99e', stroke: '#1b211d', strokeWidth: 2 }} activeDot={{ r: 5 }} /></LineChart></ResponsiveContainer></div> : <div className="trend-empty"><Activity size={18} /><span>No {selectedExercise || 'exercise'} data in this period yet.</span></div>}
        <p className="trend-caption">Metrics are shown only for the selected exercise and its appropriate unit{selectedMetric === 'Training volume' ? ' (kg × reps)' : selectedMetric === 'Best weight' ? ' (kg)' : selectedMetric === 'Distance' ? ' (km)' : selectedMetric === 'Duration' ? ' (minutes)' : ''}.</p>
      </section>
      <section className="panel trend-panel"><div className="panel-heading"><div><span className="section-kicker">INTENSITY</span><h3>Perceived effort</h3></div><span className="rpe-pill">RPE · 1–10</span></div>{rpeData.length ? <div className="trend-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={rpeData} margin={{ top: 10, right: 8, bottom: 0, left: -18 }}><CartesianGrid stroke="#28302b" vertical={false} /><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#78817a', fontSize: 9 }} minTickGap={20} /><YAxis domain={[1, 10]} axisLine={false} tickLine={false} tick={{ fill: '#78817a', fontSize: 9 }} /><Tooltip contentStyle={chartTooltip} /><Line type="monotone" dataKey="value" name="Average RPE" stroke="#9eb8ca" strokeWidth={2.2} dot={{ r: 3, fill: '#9eb8ca', stroke: '#1b211d', strokeWidth: 2 }} activeDot={{ r: 5 }} /></LineChart></ResponsiveContainer></div> : <div className="trend-empty"><Zap size={18} /><span>Record RPE on workouts to see intensity trends.</span></div>}<p className="trend-caption">Daily average for sessions where you recorded an RPE. No values are inferred.</p></section>
    </div>
  </section>;
}
