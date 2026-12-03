import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, CalendarDays, Camera, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleHelp, Dumbbell, Eye, EyeOff, FileDown, Flame, Heart, Home,
  ImagePlus, LogOut, Menu, Moon, MoreHorizontal, Plus, Search, Settings, Shield, Sun, Trophy,
  Users, X, Zap,
} from 'lucide-react';
import { auth, isFirebaseConfigured } from './firebase';
import { localDayKey, workoutDayKey } from './dates';
import {
  createGroup, getPhotos, getProfile, getWorkouts, joinGroup, loadPrivatePhoto,
  leaveGroup, listGroups, login, logout, register, removePhoto, removeWorkout, resetPassword, savePhoto, saveWorkout,
  subscribeGroupMembers, subscribeToAuth, updateUserProfile,
} from './data';
import type { Group, GroupMember, ProgressPhoto, UserProfile, Workout, WorkoutSet } from './types';
import type { User } from 'firebase/auth';

const SessionChart = lazy(() => import('./charts').then((module) => ({ default: module.SessionChart })));
const TrendSection = lazy(() => import('./charts').then((module) => ({ default: module.TrendSection })));
const initialExercises = ['Push-ups', 'Pull-ups', 'Squats', 'Bench press', 'Dumbbell press', 'Bicep curls', 'Shoulder press', 'Deadlift', 'Running', 'Plank'];
type Page = 'Dashboard' | 'Workouts' | 'Progress reports' | 'Body progress' | 'Leaderboard' | 'Friends & groups' | 'Profile & settings';
const navigation: { name: Page; icon: typeof Home }[] = [
  { name: 'Dashboard', icon: Home }, { name: 'Workouts', icon: Dumbbell },
  { name: 'Progress reports', icon: BarChart3 }, { name: 'Body progress', icon: Camera },
  { name: 'Leaderboard', icon: Trophy }, { name: 'Friends & groups', icon: Users },
];

function messageOf(error: unknown) {
  return error instanceof Error ? error.message.replace('Firebase: ', '').replace(/\s*\(auth\/[^)]+\)\.?/g, '') : 'Something went wrong. Please try again.';
}

function localDate(value = new Date()) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function totalVolume(workout: Workout) {
  return workout.sets.reduce((sum, set) => sum + set.reps * set.weightKg, 0);
}

function dateLabel(value: string, options?: Intl.DateTimeFormatOptions) {
  const date = value.length === 10 ? new Date(`${value}T12:00:00`) : new Date(value);
  return date.toLocaleDateString(undefined, options || { month: 'short', day: 'numeric' });
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [activeGroup, setActiveGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [photos, setPhotos] = useState<ProgressPhoto[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [page, setPage] = useState<Page>('Dashboard');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobileNav, setMobileNav] = useState(false);
  const [modalWorkout, setModalWorkout] = useState<Workout | 'new' | null>(null);
  const [period, setPeriod] = useState<'Week' | 'Month'>('Week');
  const registrationInProgress = useRef(false);

  useEffect(() => {
    if (!isFirebaseConfigured) { setLoading(false); return; }
    return subscribeToAuth((next) => {
      if (registrationInProgress.current) return;
      setProfile(null); setWorkouts([]); setGroups([]); setActiveGroup(null); setMembers([]); setPhotos([]); setPhotoUrls({});
      setError(''); setNotice('');
      setLoading(!!next);
      setUser(next);
    });
  }, []);

  useEffect(() => {
    let active = true;
    if (!user) {
      setProfile(null); setWorkouts([]); setGroups([]); setActiveGroup(null); setMembers([]); setPhotos([]); setPhotoUrls({});
      if (isFirebaseConfigured) setLoading(false);
      return;
    }
    setLoading(true); setError('');
    Promise.all([getProfile(user.uid), getWorkouts(user.uid), getPhotos(user.uid)])
      .then(async ([nextProfile, nextWorkouts, nextPhotos]) => {
        const nextGroups = await listGroups(user.uid);
        if (!active) return;
        setProfile(nextProfile); setWorkouts(nextWorkouts); setGroups(nextGroups); setPhotos(nextPhotos);
        if (nextGroups.length) setActiveGroup((current) => current || nextGroups[0]);
        const queryCode = new URLSearchParams(location.search).get('join');
        if (queryCode) setPage('Friends & groups');
      })
      .catch((reason) => { if (active) setError(messageOf(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    setMembers([]);
    if (!activeGroup) return;
    return subscribeGroupMembers(activeGroup.id, setMembers, (reason) => setError(messageOf(reason)));
  }, [activeGroup]);

  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];
    Promise.allSettled(photos.map(async (photo) => {
      const url = await loadPrivatePhoto(photo.storagePath);
      createdUrls.push(url);
      return [photo.id, url] as const;
    }))
      .then((results) => {
        const failed = results.find((result) => result.status === 'rejected');
        if (failed?.status === 'rejected') {
          createdUrls.forEach(URL.revokeObjectURL);
          if (active) setError(messageOf(failed.reason));
          return;
        }
        const entries = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
        if (active) setPhotoUrls(Object.fromEntries(entries));
        else createdUrls.forEach(URL.revokeObjectURL);
      })
    return () => {
      active = false;
      createdUrls.forEach(URL.revokeObjectURL);
    };
  }, [photos]);

  const uniqueDays = useMemo(() => new Set(workouts.map((item) => workoutDayKey(item.date))).size, [workouts]);
  const streak = useMemo(() => calculateStreak(workouts), [workouts]);
  const longestStreak = useMemo(() => calculateLongestStreak(workouts), [workouts]);
  const chartData = useMemo(() => {
    const days: { label: string; sessions: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const date = new Date(); date.setDate(date.getDate() - i);
      const key = localDayKey(date);
      days.push({ label: date.toLocaleDateString(undefined, { weekday: 'short' }), sessions: workouts.filter((item) => workoutDayKey(item.date) === key).length });
    }
    return days;
  }, [workouts]);

  async function refreshWorkouts() {
    if (!user) return;
    const next = await getWorkouts(user.uid);
    setWorkouts(next);
  }

  async function handleWorkoutSave(workout: Omit<Workout, 'id'>, id?: string) {
    if (!user) return;
    setBusy(true); setError('');
    try {
      await saveWorkout(user.uid, workout, id);
      await refreshWorkouts();
      setModalWorkout(null);
      setNotice(id ? 'Workout updated.' : 'Workout saved. Keep showing up.');
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function handleDeleteWorkout(item: Workout) {
    if (!user || !window.confirm(`Delete your ${item.exercise} workout from ${dateLabel(item.date)}? This cannot be undone.`)) return;
    setBusy(true); setError('');
    try {
      await removeWorkout(user.uid, item.id); await refreshWorkouts(); setNotice('Workout deleted.');
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function handlePhotoUpload(file: File, date: string, notes: string) {
    if (!user) return;
    setBusy(true); setError('');
    try {
      const saved = await savePhoto(user.uid, file, date, notes);
      setPhotos((current) => [saved, ...current].sort((a, b) => b.date.localeCompare(a.date))); setNotice('Your private photo was saved.');
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function handlePhotoDelete(photo: ProgressPhoto) {
    if (!user || !window.confirm('Delete this progress photo permanently?')) return;
    setBusy(true); setError('');
    try {
      await removePhoto(user.uid, photo);
      setPhotos((items) => items.filter((item) => item.id !== photo.id));
      setPhotoUrls((urls) => { URL.revokeObjectURL(urls[photo.id]); const next = { ...urls }; delete next[photo.id]; return next; });
      setNotice('Photo deleted.');
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function handleProfileSave(updates: Partial<UserProfile>) {
    if (!user || !profile) return;
    setBusy(true); setError('');
    try {
      const updated = { ...profile, ...updates };
      await updateUserProfile(user.uid, updates);
      setProfile(updated);
      setNotice('Your settings were saved.');
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function handleRegister(email: string, password: string, username: string, displayName: string) {
    registrationInProgress.current = true;
    try {
      await register(email, password, username, displayName);
    } finally {
      registrationInProgress.current = false;
      setProfile(null); setWorkouts([]); setGroups([]); setActiveGroup(null); setMembers([]); setPhotos([]); setPhotoUrls({});
      setError(''); setNotice('');
      setLoading(!!auth?.currentUser);
      setUser(auth?.currentUser ?? null);
    }
  }

  async function handleCreateGroup(name: string) {
    if (!user || !profile) return;
    setBusy(true); setError('');
    try {
      const group = await createGroup(user.uid, profile, name);
      const next = [...groups, group]; setGroups(next); setActiveGroup(group);
      setNotice('Group created. Share your invite code with friends.');
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function handleJoinGroup(code: string) {
    if (!user || !profile) return;
    setBusy(true); setError('');
    try {
      const group = await joinGroup(user.uid, profile, code);
      setGroups((current) => current.some((item) => item.id === group.id) ? current : [...current, group]);
      setActiveGroup(group);
      setNotice(`You joined ${group.name}.`);
      history.replaceState(null, '', location.pathname);
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  async function handleLeaveGroup(group: Group) {
    if (!user || busy || !window.confirm(`Leave ${group.name}? You can rejoin with its invite link.`)) return;
    setBusy(true); setError('');
    try {
      await leaveGroup(user.uid, group.id);
      const nextGroups = groups.filter((item) => item.id !== group.id);
      setGroups(nextGroups);
      setActiveGroup((current) => current?.id === group.id ? nextGroups[0] || null : current);
      setNotice(`You left ${group.name}.`);
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }

  if (!isFirebaseConfigured) return <FirebaseSetup />;
  if (loading) return <div className="loading-screen"><div className="brand-mark"><Activity size={21} /></div><div className="loader" />Loading your space</div>;
  if (!user) return <AuthScreen onLogin={async (email, password) => { setError(''); await login(email, password); }} onRegister={handleRegister} onReset={async (email) => resetPassword(email)} />;
  if (!profile) return <AuthIssue error={error || 'Your account profile is not available.'} onLogout={() => logout()} />;

  return (
    <div className={`app-shell theme-${profile.theme}`}>
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand"><div className="brand-mark"><Activity size={21} strokeWidth={2.2} /></div><span>stride<span className="brand-dot">.</span></span></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="nav-list" aria-label="Main navigation">
          {navigation.map(({ name, icon: Icon }) => (
            <button key={name} className={`nav-item ${page === name ? 'active' : ''}`} onClick={() => { setPage(name); setMobileNav(false); }}>
              <Icon size={18} strokeWidth={1.8} /><span>{name}</span>{name === 'Leaderboard' && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip"><div className="tip-icon"><Zap size={16} /></div><p>Consistency beats intensity.<br /><span>One day at a time.</span></p></div>
          <button className={`nav-item ${page === 'Profile & settings' ? 'active' : ''}`} onClick={() => { setPage('Profile & settings'); setMobileNav(false); }}><Settings size={18} /><span>Profile & settings</span></button>
          <div className="sidebar-profile">
            <div className="avatar">{profile.displayName.slice(0, 1).toUpperCase()}</div>
            <div className="user-mini"><strong>{profile.displayName}</strong><span>@{profile.username}</span></div>
            <button className="icon-button logout-button" title="Log out" onClick={() => logout()}><LogOut size={17} /></button>
          </div>
        </div>
      </aside>
      {mobileNav && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{page}</strong></div>
          <div className="topbar-right"><span className="today-label"><CalendarDays size={15} />{new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span><div className="avatar avatar-small">{profile.displayName.slice(0, 1).toUpperCase()}</div></div>
        </header>
        {(error || notice) && <div className={`toast ${error ? 'toast-error' : ''}`} role="status">{error ? <CircleHelp size={17} /> : <Check size={17} />}{error || notice}<button className="toast-close" aria-label="Dismiss" onClick={() => { setError(''); setNotice(''); }}><X size={15} /></button></div>}
        <div className="page-content">
          {page === 'Dashboard' && <Dashboard profile={profile} workouts={workouts} days={uniqueDays} streak={streak} longestStreak={longestStreak} chartData={chartData} onAdd={() => setModalWorkout('new')} onNavigate={setPage} />}
          {page === 'Workouts' && <WorkoutsPage workouts={workouts} customExercises={profile.customExercises} onAdd={() => setModalWorkout('new')} onEdit={setModalWorkout} onDelete={handleDeleteWorkout} />}
          {page === 'Progress reports' && <ReportsPage workouts={workouts} period={period} setPeriod={setPeriod} />}
          {page === 'Body progress' && <BodyProgressPage photos={photos} photoUrls={photoUrls} busy={busy} onUpload={handlePhotoUpload} onDelete={handlePhotoDelete} />}
          {page === 'Friends & groups' && <GroupsPage groups={groups} activeGroup={activeGroup} members={members} uid={user.uid} busy={busy} onSelect={setActiveGroup} onCreate={handleCreateGroup} onJoin={handleJoinGroup} onLeave={handleLeaveGroup} />}
          {page === 'Leaderboard' && <LeaderboardPage groups={groups} activeGroup={activeGroup} members={members} uid={user.uid} onSelect={setActiveGroup} />}
          {page === 'Profile & settings' && <SettingsPage profile={profile} busy={busy} onSave={handleProfileSave} onLogout={() => logout()} />}
        </div>
      </main>
      {modalWorkout && <WorkoutModal item={modalWorkout === 'new' ? null : modalWorkout} exercises={[...initialExercises, ...profile.customExercises]} busy={busy} onClose={() => setModalWorkout(null)} onSave={handleWorkoutSave} onAddExercise={async (name) => {
        const next = [...new Set([...profile.customExercises, name.trim()])];
        await handleProfileSave({ customExercises: next });
      }} />}
    </div>
  );
}

function calculateStreak(workouts: Workout[]) {
  const keys = new Set(workouts.map((item) => workoutDayKey(item.date)));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
  let date = keys.has(localDayKey(today)) ? today : yesterday;
  let count = 0;
  while (keys.has(localDayKey(date))) { count++; date = new Date(date); date.setDate(date.getDate() - 1); }
  return count;
}

function calculateLongestStreak(workouts: Workout[]) {
  const days = [...new Set(workouts.map((item) => workoutDayKey(item.date)))].sort();
  let longest = 0;
  let current = 0;
  let previous: Date | null = null;
  for (const day of days) {
    const [year, month, dayOfMonth] = day.split('-').map(Number);
    const date = new Date(year, month - 1, dayOfMonth, 12);
    const difference = previous ? Math.round((date.getTime() - previous.getTime()) / 86400000) : 0;
    current = difference === 1 ? current + 1 : 1;
    longest = Math.max(longest, current);
    previous = date;
  }
  return longest;
}

function FirebaseSetup() {
  return <div className="setup-screen"><div className="setup-card"><div className="brand-mark"><Activity size={21} /></div><span className="eyebrow">WELCOME TO STRIDE</span><h1>Your training, <em>your story.</em></h1><p>Connect a Firebase project to start tracking workouts and sharing progress with your group.</p><ol><li>Create a Firebase project and register a web app.</li><li>Enable Email/Password Authentication, Firestore, and Storage.</li><li>Copy <code>.env.example</code> to <code>.env.local</code>, then add your Firebase config values.</li><li>Deploy <code>firestore.rules</code> and <code>storage.rules</code> before sharing the app.</li></ol><div className="setup-note"><Shield size={16} />No workout or photo data is stored in this app until Firebase is configured.</div></div></div>;
}

function AuthIssue({ error, onLogout }: { error: string; onLogout: () => void }) {
  return <div className="setup-screen"><div className="setup-card"><div className="brand-mark"><Shield size={20} /></div><span className="eyebrow">ACCOUNT SETUP</span><h1>We couldn't load your profile.</h1><p>{error}</p><p>If you updated Firestore rules or recently changed your account, check the project setup and try again.</p><button className="button button-primary" onClick={onLogout}>Sign out</button></div></div>;
}

function AuthScreen({ onLogin, onRegister, onReset }: {
  onLogin: (email: string, password: string) => Promise<unknown>;
  onRegister: (email: string, password: string, username: string, name: string) => Promise<unknown>;
  onReset: (email: string) => Promise<unknown>;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [username, setUsername] = useState(''); const [name, setName] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      if (mode === 'register') {
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) throw new Error('Username must be 3–20 characters using letters, numbers, or underscores.');
        if (name.trim().length < 2) throw new Error('Please enter a display name.');
        await onRegister(email, password, username, name);
      } else if (mode === 'reset') {
        await onReset(email); setMessage('Password reset email sent. Check your inbox.');
      } else await onLogin(email, password);
    } catch (reason) { setError(messageOf(reason)); }
    finally { setBusy(false); }
  }
  const isRegister = mode === 'register';
  return <div className="auth-page">
    <section className="auth-story"><div className="brand"><div className="brand-mark"><Activity size={21} /></div><span>stride<span className="brand-dot">.</span></span></div><div className="story-copy"><span className="eyebrow">THE LONG GAME, MADE PERSONAL</span><h1>Progress isn't<br />always <em>loud.</em></h1><p>A calmer way to build strength, stay consistent, and notice how far you've come.</p><div className="story-quote"><div className="quote-line" /><p>“You don't have to be extreme,<br />just consistent.”</p><span>— YOUR FUTURE SELF</span></div></div><div className="story-footer"><span>PRIVATE BY DESIGN</span><span>BUILT FOR THE LONG RUN</span></div></section>
    <section className="auth-panel"><div className="auth-form-wrap"><span className="eyebrow">{mode === 'register' ? 'START YOUR JOURNEY' : mode === 'reset' ? 'ACCOUNT RECOVERY' : 'WELCOME BACK'}</span><h2>{mode === 'register' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in to Stride'}</h2><p className="muted">{mode === 'register' ? 'A little progress adds up. Let’s get started.' : mode === 'reset' ? 'We’ll email you a secure password reset link.' : 'Your next small win is waiting.'}</p>
      <form className="auth-form" onSubmit={submit}>
        {isRegister && <><label>Display name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="How should we call you?" required maxLength={60} /></label><label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="e.g. alex_moves" required maxLength={20} autoComplete="username" /></label></>}
        <label>Email address<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email" /></label>
        {mode !== 'reset' && <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isRegister ? 'At least 6 characters' : 'Enter your password'} required minLength={6} autoComplete={isRegister ? 'new-password' : 'current-password'} /></label>}
        {error && <div className="inline-error">{error}</div>}{message && <div className="inline-success">{message}</div>}
        {mode === 'login' && <button type="button" className="text-button forgot-link" onClick={() => { setMode('reset'); setError(''); }}>Forgot password?</button>}
        <button className="button button-primary button-wide" disabled={busy}>{busy ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}<ChevronRight size={16} /></button>
      </form>
      <div className="auth-switch">{mode === 'login' ? <>New to Stride? <button className="text-button" onClick={() => { setMode('register'); setError(''); }}>Create an account</button></> : <><button className="text-button" onClick={() => { setMode('login'); setError(''); }}>Back to sign in</button></>}</div>
      <div className="auth-privacy"><Shield size={15} />Your personal training data stays yours.</div>
    </div></section>
  </div>;
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: React.ReactNode; description: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function Dashboard({ profile, workouts, days, streak, longestStreak, chartData, onAdd, onNavigate }: {
  profile: UserProfile; workouts: Workout[]; days: number; streak: number; longestStreak: number; chartData: { label: string; sessions: number }[];
  onAdd: () => void; onNavigate: (page: Page) => void;
}) {
  const thisWeek = workouts.filter((item) => {
    const date = new Date(item.date); const start = new Date(); start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); start.setHours(0, 0, 0, 0); return date >= start;
  });
  const activeWeekdays = new Set(currentWeekKeys().filter((key) => workouts.some((item) => workoutDayKey(item.date) === key)));
  const activeDaysCalendar = calendarDays(workouts);
  const recent = workouts.slice(0, 4);
  const exerciseCount = Object.entries(workouts.reduce<Record<string, number>>((acc, item) => { acc[item.exercise] = (acc[item.exercise] || 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1])[0];
  return <div className="page-wrap">
    <PageHeading eyebrow="YOUR TRAINING SPACE" title={<>Good {greeting()}, <em>{profile.displayName.split(' ')[0]}.</em></>} description="A little progress, one session at a time." action={<button className="button button-primary" onClick={onAdd}><Plus size={17} /> Log a workout</button>} />
    <div className="metric-grid">
      <MetricCard label="Total sessions" value={workouts.length} icon={<Dumbbell size={17} />} detail="All recorded workouts" />
      <MetricCard label="Active days" value={days} icon={<CalendarDays size={17} />} detail="Days you showed up" />
      <MetricCard label="Current streak" value={`${streak} ${streak === 1 ? 'day' : 'days'}`} icon={<Flame size={17} />} detail={streak ? 'Keep the rhythm going' : 'Start a new streak today'} />
      <MetricCard label="This week" value={thisWeek.length} icon={<Zap size={17} />} detail="Sessions this week" />
    </div>
    <div className="dashboard-grid">
      <section className="panel chart-panel"><div className="panel-heading"><div><span className="section-kicker">SHOWING UP</span><h3>Your last 14 days</h3></div><span className="chart-legend"><i /> Sessions</span></div>
        {workouts.length ? <div className="chart-area"><Suspense fallback={<div className="chart-loading" /> }><SessionChart data={chartData} /></Suspense></div> : <EmptyState title="Your journey starts here" detail="Log a workout and your consistency will show up here." action={<button className="text-button" onClick={onAdd}>Add your first workout <ChevronRight size={15} /></button>} />}
      </section>
      <section className="panel streak-panel"><div className="panel-heading"><div><span className="section-kicker">YOUR MOMENTUM</span><h3>Streak & rhythm</h3></div><div className="streak-icon"><Flame size={18} /></div></div><div className="streak-number">{streak}<span>day{streak === 1 ? '' : 's'}</span></div><p className="muted">{streak ? 'Your consistency is building. Keep it gentle and keep it going.' : 'Every streak starts with one session.'}</p><div className="longest-streak"><span>Longest streak</span><strong>{longestStreak} {longestStreak === 1 ? 'day' : 'days'}</strong></div><div className="streak-week">{weekLetters().map((letter, index) => <div key={letter + index} className={`week-day ${activeWeekdays.has(currentWeekKeys()[index]) ? 'done' : ''}`}><span>{letter}</span><i>{activeWeekdays.has(currentWeekKeys()[index]) ? <Check size={12} /> : ''}</i></div>)}</div><button className="panel-link" onClick={() => onNavigate('Progress reports')}>See your consistency <ChevronRight size={15} /></button></section>
    </div>
    <div className="lower-grid">
      <section className="panel"><div className="panel-heading"><div><span className="section-kicker">RECENT ACTIVITY</span><h3>Last workouts</h3></div><button className="panel-link" onClick={() => onNavigate('Workouts')}>View all <ChevronRight size={15} /></button></div>
        {recent.length ? <div className="recent-list">{recent.map((item) => <div className="recent-row" key={item.id}><div className="exercise-icon"><Dumbbell size={16} /></div><div className="recent-main"><strong>{item.exercise}</strong><span>{item.sets.length} sets · {setSummary(item)}</span></div><div className="recent-date">{dateLabel(item.date)}</div></div>)}</div> : <div className="small-empty">Your saved workouts will appear here.</div>}
      </section>
      <section className="panel focus-panel"><div className="panel-heading"><div><span className="section-kicker">A SMALL WIN</span><h3>Keep your focus</h3></div><div className="focus-icon"><Heart size={17} /></div></div><p className="focus-copy">{exerciseCount ? `You've come back to ${exerciseCount[0]} ${exerciseCount[1]} times. That kind of repetition is where progress takes shape.` : 'Start with something simple. The most useful workout is the one you can repeat.'}</p><button className="panel-link" onClick={() => onNavigate('Workouts')}>Build your history <ChevronRight size={15} /></button></section>
    </div>
    <section className="panel calendar-panel"><div className="panel-heading"><div><span className="section-kicker">CONSISTENCY, AT A GLANCE</span><h3>Your last four weeks</h3></div><span className="calendar-legend"><i /> Workout day</span></div><div className="calendar-week-labels">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div><div className="calendar-grid">{activeDaysCalendar.map(({ key, day, isFuture, active }) => <div key={key} className={`calendar-day ${active ? 'calendar-active' : ''} ${isFuture ? 'calendar-future' : ''}`} title={`${dateLabel(key, { weekday: 'long', month: 'long', day: 'numeric' })}${active ? ' · Workout logged' : ''}`}>{day}</div>)}</div><div className="calendar-footer"><span>{activeDaysCalendar.filter((item) => item.active).length} active days shown</span><span>Past 28 days</span></div></section>
  </div>;
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}
function currentWeekKeys() {
  const monday = new Date();
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(12, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return localDayKey(date);
  });
}
function calendarDays(workouts: Workout[]) {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  today.setDate(today.getDate() - ((today.getDay() + 6) % 7) - 21);
  const tomorrow = new Date();
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return Array.from({ length: 28 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() + index);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { key, day: date.getDate(), isFuture: date >= tomorrow, active: workouts.some((item) => workoutDayKey(item.date) === key) };
  });
}
function weekLetters() { return ['M', 'T', 'W', 'T', 'F', 'S', 'S']; }
function setSummary(item: Workout) {
  const reps = item.sets.reduce((sum, set) => sum + set.reps, 0);
  const weight = Math.max(...item.sets.map((set) => set.weightKg), 0);
  const duration = item.sets.reduce((sum, set) => sum + set.durationMinutes, 0);
  const distance = item.sets.reduce((sum, set) => sum + set.distanceKm, 0);
  if (distance) return `${item.sets.length} sets · ${distance.toFixed(1)} km · ${duration} min`;
  if (weight) return `${item.sets.length} sets · ${reps} reps · ${weight} kg`;
  if (duration) return `${item.sets.length} sets · ${duration} min`;
  return `${item.sets.length} sets · ${reps} reps`;
}

function MetricCard({ label, value, icon, detail }: { label: string; value: React.ReactNode; icon: React.ReactNode; detail: string }) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span><span className="metric-icon">{icon}</span></div><strong>{value}</strong><small>{detail}</small></div>;
}

function EmptyState({ title, detail, action }: { title: string; detail: string; action?: React.ReactNode }) {
  return <div className="empty-state"><div className="empty-icon"><Activity size={21} /></div><strong>{title}</strong><p>{detail}</p>{action}</div>;
}

function WorkoutsPage({ workouts, customExercises, onAdd, onEdit, onDelete }: {
  workouts: Workout[]; customExercises: string[]; onAdd: () => void; onEdit: (item: Workout) => void; onDelete: (item: Workout) => void;
}) {
  const [search, setSearch] = useState(''); const [exercise, setExercise] = useState('All exercises'); const [fromDate, setFromDate] = useState(''); const [toDate, setToDate] = useState('');
  const options = ['All exercises', ...new Set(workouts.map((item) => item.exercise))];
  const filtered = workouts.filter((item) => item.exercise.toLowerCase().includes(search.toLowerCase()) && (exercise === 'All exercises' || item.exercise === exercise) && (!fromDate || workoutDayKey(item.date) >= fromDate) && (!toDate || workoutDayKey(item.date) <= toDate));
  const personalRecords = useMemo(() => {
    const grouped = workouts.reduce<Record<string, Workout[]>>((acc, item) => { (acc[item.exercise] ||= []).push(item); return acc; }, {});
    return Object.entries(grouped).map(([name, entries]) => {
      const sets = entries.flatMap((entry) => entry.sets);
      const metric = sets.some((set) => set.weightKg) ? 'weightKg' : sets.some((set) => set.distanceKm) ? 'distanceKm' : sets.some((set) => set.durationMinutes) ? 'durationMinutes' : 'reps';
      const value = Math.max(...sets.map((set) => set[metric]));
      return { name, value, unit: metric === 'weightKg' ? 'kg' : metric === 'distanceKm' ? 'km' : metric === 'durationMinutes' ? 'min' : 'reps' };
    }).filter((record) => record.value > 0).sort((a, b) => b.value - a.value);
  }, [workouts]);
  return <div className="page-wrap"><PageHeading eyebrow="YOUR TRAINING LOG" title={<>Workouts <em>& records.</em></>} description="Every session counts. Keep track of the work you put in." action={<button className="button button-primary" onClick={onAdd}><Plus size={17} /> Log workout</button>} />
    {!!personalRecords.length && <div className="records-strip"><div className="records-label"><Trophy size={16} /><span>PERSONAL BESTS</span></div>{personalRecords.slice(0, 4).map(({ name, value, unit }) => <div className="record-chip" key={name}><span>{name}</span><strong>{value} <small>{unit}</small></strong></div>)}</div>}
    <section className="panel workout-panel"><div className="panel-heading"><div><span className="section-kicker">SESSION HISTORY</span><h3>All workouts <small className="count-pill">{filtered.length}</small></h3></div></div>
      <div className="filters"><label className="search-field"><Search size={16} /><input placeholder="Search exercises" value={search} onChange={(event) => setSearch(event.target.value)} /></label><select value={exercise} onChange={(event) => setExercise(event.target.value)}>{options.map((item) => <option key={item}>{item}</option>)}</select><label className="date-filter"><span>From</span><input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label><label className="date-filter"><span>To</span><input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label></div>
      {filtered.length ? <div className="workout-table-wrap"><table className="workout-table"><thead><tr><th>EXERCISE</th><th>DATE</th><th>SETS / PERFORMANCE</th><th>INTENSITY</th><th></th></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td><div className="table-exercise"><div className="exercise-icon"><Dumbbell size={15} /></div><strong>{item.exercise}</strong></div></td><td>{dateLabel(item.date, { month: 'short', day: 'numeric', year: 'numeric' })}</td><td>{setSummary(item)}</td><td>{item.rpe ? <span className="rpe-pill">RPE {item.rpe}</span> : <span className="muted">—</span>}</td><td><div className="row-actions"><button title="Edit workout" onClick={() => onEdit(item)}><Settings size={15} /></button><button title="Delete workout" onClick={() => onDelete(item)}><X size={16} /></button></div></td></tr>)}</tbody></table></div> : <EmptyState title={workouts.length ? 'No matching workouts' : 'Your log is ready'} detail={workouts.length ? 'Try adjusting your search or filters.' : 'Add your first workout to start building your training history.'} action={!workouts.length ? <button className="text-button" onClick={onAdd}>Log a workout <ChevronRight size={15} /></button> : undefined} />}
    </section>
    <p className="privacy-footnote"><Shield size={14} /> Your training log is private and only visible to you.</p>
  </div>;
}

function WorkoutModal({ item, exercises, busy, onClose, onSave, onAddExercise }: {
  item: Workout | null; exercises: string[]; busy: boolean; onClose: () => void;
  onSave: (workout: Omit<Workout, 'id'>, id?: string) => Promise<void>;
  onAddExercise: (name: string) => Promise<void>;
}) {
  const [exercise, setExercise] = useState(item?.exercise || 'Push-ups');
  const [date, setDate] = useState(item ? localDate(new Date(item.date)) : localDate());
  const [sets, setSets] = useState<WorkoutSet[]>(item?.sets || [{ reps: 0, weightKg: 0, durationMinutes: 0, distanceKm: 0 }]);
  const [rpe, setRpe] = useState(item?.rpe?.toString() || ''); const [notes, setNotes] = useState(item?.notes || '');
  const [custom, setCustom] = useState(''); const [formError, setFormError] = useState('');
  const [weighted, setWeighted] = useState(item ? item.sets.some((set) => set.weightKg > 0) : /press|curl|deadlift|squat|weight/i.test(exercise));
  const [timed, setTimed] = useState(item ? item.sets.some((set) => set.durationMinutes > 0) : /run|plank/i.test(exercise));
  const hasDistance = /run|walk|cycle/i.test(exercise);
  function updateSet(index: number, key: keyof WorkoutSet, value: string) {
    setSets((current) => current.map((set, i) => i === index ? { ...set, [key]: Number(value) || 0 } : set));
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setFormError('');
    if (busy) return;
    if (!exercise) return setFormError('Choose an exercise.');
    if (!date || Number.isNaN(new Date(date).getTime())) return setFormError('Choose a valid date and time.');
    if (new Date(date) > new Date()) return setFormError('Workout date cannot be in the future.');
    if (!sets.length || sets.some((set) => !(set.reps || set.durationMinutes || set.distanceKm))) return setFormError('Add at least one set with reps, duration, or distance.');
    await onSave({ exercise, date: new Date(date).toISOString(), sets, rpe: rpe ? Number(rpe) : null, notes: notes.trim() }, item?.id);
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="workout-dialog-title">
    <div className="modal-heading"><div><span className="eyebrow">{item ? 'EDIT SESSION' : 'NEW SESSION'}</span><h2 id="workout-dialog-title">{item ? 'Update your workout' : 'Log a workout'}</h2><p>Record the details that matter to you.</p></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={19} /></button></div>
    <form onSubmit={submit} className="modal-form">
      <div className="form-grid"><label>Exercise<select value={exercise} onChange={(event) => { const name = event.target.value; setExercise(name); setWeighted(/press|curl|deadlift|squat|weight/i.test(name)); setTimed(/run|plank/i.test(name)); }}>{exercises.map((name) => <option key={name}>{name}</option>)}</select></label><label>Date & time<input type="datetime-local" value={date} onChange={(event) => setDate(event.target.value)} required /></label></div>
      <div className="custom-exercise-row"><input value={custom} onChange={(event) => setCustom(event.target.value)} placeholder="Add a custom exercise" maxLength={40} /><button type="button" className="button button-outline button-compact" disabled={busy} onClick={async () => { const name = custom.trim(); if (!name || busy) return; await onAddExercise(name); setExercise(name); setCustom(''); }}>Add</button></div>
      <div className="workout-mode-toggles"><label><input type="checkbox" checked={weighted} onChange={(event) => setWeighted(event.target.checked)} /> Include weight</label><label><input type="checkbox" checked={timed} onChange={(event) => setTimed(event.target.checked)} /> Include duration</label></div>
      <div className="set-heading"><strong>Sets</strong><span>{weighted ? 'Weight and reps' : timed ? 'Reps or duration' : 'Repetitions'}</span></div>
      <div className="set-rows"><div className="set-label-row" style={{ gridTemplateColumns: `42px repeat(${1 + Number(weighted) + Number(timed) + Number(hasDistance)}, minmax(0, 1fr)) 28px` }}><span>SET</span>{weighted && <span>WEIGHT KG</span>}<span>REPS</span>{timed && <span>MINUTES</span>}{hasDistance && <span>KM</span>}<span></span></div>
        {sets.map((set, index) => <div className="set-row" style={{ gridTemplateColumns: `42px repeat(${1 + Number(weighted) + Number(timed) + Number(hasDistance)}, minmax(0, 1fr)) 28px` }} key={index}><span className="set-index">{String(index + 1).padStart(2, '0')}</span>{weighted && <input aria-label={`Set ${index + 1} weight in kilograms`} type="number" min="0" step="0.5" value={set.weightKg || ''} onChange={(event) => updateSet(index, 'weightKg', event.target.value)} placeholder="0" />}<input aria-label={`Set ${index + 1} reps`} type="number" min="0" value={set.reps || ''} onChange={(event) => updateSet(index, 'reps', event.target.value)} placeholder="0" />{timed && <input aria-label={`Set ${index + 1} minutes`} type="number" min="0" step="0.5" value={set.durationMinutes || ''} onChange={(event) => updateSet(index, 'durationMinutes', event.target.value)} placeholder="0" />}{hasDistance && <input aria-label={`Set ${index + 1} distance in kilometers`} type="number" min="0" step="0.1" value={set.distanceKm || ''} onChange={(event) => updateSet(index, 'distanceKm', event.target.value)} placeholder="0" />}<button type="button" className="remove-set" aria-label={`Remove set ${index + 1}`} disabled={sets.length === 1} onClick={() => setSets((current) => current.filter((_, i) => i !== index))}><X size={15} /></button></div>)}
      </div>
      <button type="button" className="text-button add-set" onClick={() => setSets((current) => [...current, { reps: 0, weightKg: 0, durationMinutes: 0, distanceKm: 0 }])}><Plus size={15} /> Add set</button>
      <div className="form-grid"><label>Effort <span className="label-optional">OPTIONAL</span><select value={rpe} onChange={(event) => setRpe(event.target.value)}><option value="">Not recorded</option>{Array.from({ length: 10 }, (_, i) => i + 1).map((value) => <option key={value} value={value}>{value} / 10{value === 10 ? ' · Max effort' : value === 1 ? ' · Very light' : ''}</option>)}</select></label><label>Notes <span className="label-optional">OPTIONAL</span><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="How did it feel?" maxLength={280} /></label></div>
      {formError && <div className="inline-error">{formError}</div>}
      <div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : item ? 'Save changes' : 'Save workout'}<Check size={16} /></button></div>
    </form>
  </section></div>;
}

function ReportsPage({ workouts, period, setPeriod }: { workouts: Workout[]; period: 'Week' | 'Month'; setPeriod: (period: 'Week' | 'Month') => void }) {
  const [trendRange, setTrendRange] = useState('30 days');
  const [trendExercise, setTrendExercise] = useState('');
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const daysInPeriod = period === 'Week' ? 7 : end.getDate();
  const start = period === 'Week' ? new Date(end) : new Date(end.getFullYear(), end.getMonth(), 1);
  if (period === 'Week') start.setDate(end.getDate() - ((end.getDay() + 6) % 7));
  start.setHours(0, 0, 0, 0);
  const previousStart = new Date(start);
  const previousEnd = new Date(start);
  if (period === 'Week') {
    previousStart.setDate(start.getDate() - 7);
  } else {
    previousStart.setMonth(start.getMonth() - 1);
    previousEnd.setMonth(start.getMonth() - 1);
    previousEnd.setDate(Math.min(daysInPeriod, new Date(previousEnd.getFullYear(), previousEnd.getMonth() + 1, 0).getDate()) + 1);
  }
  const current = workouts.filter((item) => new Date(item.date) >= start && new Date(item.date) <= end);
  const previous = workouts.filter((item) => new Date(item.date) >= previousStart && new Date(item.date) < previousEnd);
  const activeDays = new Set(current.map((item) => workoutDayKey(item.date))).size;
  const previousDays = new Set(previous.map((item) => workoutDayKey(item.date))).size;
  const volume = current.reduce((sum, item) => sum + totalVolume(item), 0);
  const previousVolume = previous.reduce((sum, item) => sum + totalVolume(item), 0);
  const reps = current.reduce((sum, item) => sum + item.sets.reduce((total, set) => total + set.reps, 0), 0);
  const previousReps = previous.reduce((sum, item) => sum + item.sets.reduce((total, set) => total + set.reps, 0), 0);
  const exerciseTypes = workouts.reduce<Record<string, 'weightKg' | 'distanceKm' | 'durationMinutes' | 'reps'>>((acc, item) => {
    if (acc[item.exercise]) return acc;
    const sets = workouts.filter((candidate) => candidate.exercise === item.exercise).flatMap((candidate) => candidate.sets);
    acc[item.exercise] = sets.some((set) => set.weightKg) ? 'weightKg' : sets.some((set) => set.distanceKm) ? 'distanceKm' : sets.some((set) => set.durationMinutes) ? 'durationMinutes' : 'reps';
    return acc;
  }, {});
  const bestByExercise: Record<string, number> = {};
  const records: { workout: Workout; value: number; unit: string }[] = [];
  for (const workout of [...workouts].sort((a, b) => a.date.localeCompare(b.date))) {
    const metric = exerciseTypes[workout.exercise];
    const value = metric === 'reps' ? Math.max(...workout.sets.map((set) => set.reps)) : Math.max(...workout.sets.map((set) => set[metric]));
    if (new Date(workout.date) >= start && new Date(workout.date) <= end && value > (bestByExercise[workout.exercise] || 0)) {
      records.push({ workout, value, unit: metric === 'weightKg' ? 'kg' : metric === 'distanceKm' ? 'km' : metric === 'durationMinutes' ? 'min' : 'reps' });
    }
    bestByExercise[workout.exercise] = Math.max(bestByExercise[workout.exercise] || 0, value);
  }
  const consistency = Math.round(activeDays / daysInPeriod * 100);
  const volumeChange = changePercent(volume, previousVolume);
  const repsChange = changePercent(reps, previousReps);
  return <div className="page-wrap"><PageHeading eyebrow="YOUR PROGRESS REPORT" title={<>The work is <em>adding up.</em></>} description="A clear look at your consistency and training over time." action={<div className="segmented-control"><button className={period === 'Week' ? 'selected' : ''} onClick={() => setPeriod('Week')}>Weekly</button><button className={period === 'Month' ? 'selected' : ''} onClick={() => setPeriod('Month')}>Monthly</button></div>} />
    <div className="report-period"><CalendarDays size={15} /> {dateLabel(start.toISOString())} — {dateLabel(end.toISOString())}<span>Compared with the previous {period.toLowerCase()}</span></div>
    {workouts.length ? <>
      <div className="report-grid">
        <ReportMetric label="Consistency" value={`${consistency}%`} detail={`${activeDays} active days of ${daysInPeriod}`} delta={previous.length ? `${activeDays - previousDays >= 0 ? '+' : ''}${activeDays - previousDays} days` : 'First period'} positive={activeDays >= previousDays} icon={<CalendarDays size={17} />} />
        <ReportMetric label="Workout sessions" value={current.length} detail={`${previous.length} in the previous period`} delta={previous.length ? `${current.length - previous.length >= 0 ? '+' : ''}${current.length - previous.length} sessions` : 'First period'} positive={current.length >= previous.length} icon={<Activity size={17} />} />
        <ReportMetric label="Training volume" value={volume ? `${Math.round(volume).toLocaleString()} kg` : '—'} detail="Sets × reps × weight, comparable lifts" delta={previousVolume ? `${volumeChange >= 0 ? '+' : ''}${volumeChange}%` : volume ? 'First period' : 'No data'} positive={volume >= previousVolume} icon={<Dumbbell size={17} />} />
        <ReportMetric label="Repetitions" value={reps.toLocaleString()} detail="Total recorded reps" delta={previous.length ? `${repsChange >= 0 ? '+' : ''}${repsChange}%` : 'First period'} positive={reps >= previousReps} icon={<Zap size={17} />} />
      </div>
      <Suspense fallback={<div className="panel trend-loading">Loading your charts…</div>}><TrendSection workouts={workouts} range={trendRange} setRange={setTrendRange} exercise={trendExercise} setExercise={setTrendExercise} /></Suspense>
      <div className="report-detail-grid"><section className="panel"><div className="panel-heading"><div><span className="section-kicker">THIS PERIOD</span><h3>Sessions you logged</h3></div></div>{current.length ? <div className="recent-list">{current.map((item) => <div className="recent-row" key={item.id}><div className="exercise-icon"><Dumbbell size={16} /></div><div className="recent-main"><strong>{item.exercise}</strong><span>{setSummary(item)}</span></div><div className="recent-date">{dateLabel(item.date)}</div></div>)}</div> : <div className="small-empty">No workouts in this period yet. Keep your report grounded in real sessions.</div>}</section>
        <section className="panel report-highlight"><div className="panel-heading"><div><span className="section-kicker">PERSONAL RECORDS</span><h3>New bests this period</h3></div><div className="focus-icon"><Trophy size={17} /></div></div>{records.length ? <div className="highlight-list">{records.map(({ workout, value, unit }) => <div key={workout.id}><span className="record-star">✦</span><span><strong>{workout.exercise} · {value} {unit}</strong><small>Best logged performance · {dateLabel(workout.date)}</small></span></div>)}</div> : <p className="muted report-note">No new personal bests in this period. Your earlier records remain part of your history.</p>}<button className="button button-outline button-compact export-button" onClick={() => window.print()}><FileDown size={15} /> Export / print report</button></section></div>
    </> : <EmptyState title="Your report will grow with you" detail="Once you log a few workouts, you'll see an honest picture of your consistency and progress here." />}
    <p className="privacy-footnote"><Shield size={14} /> All insights are calculated from your own saved workout history. No estimated or sample metrics.</p>
  </div>;
}

function changePercent(current: number, previous: number) {
  return previous ? Math.round((current - previous) / previous * 100) : current ? 100 : 0;
}
function ReportMetric({ label, value, detail, delta, positive, icon }: { label: string; value: React.ReactNode; detail: string; delta: string; positive: boolean; icon: React.ReactNode }) {
  return <div className="report-metric panel"><div className="metric-top"><span>{label}</span><span className="metric-icon">{icon}</span></div><strong>{value}</strong><small>{detail}</small><span className={`delta-pill ${positive ? 'delta-positive' : 'delta-neutral'}`}>{positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{delta}</span></div>;
}

function BodyProgressPage({ photos, photoUrls, busy, onUpload, onDelete }: {
  photos: ProgressPhoto[]; photoUrls: Record<string, string>; busy: boolean;
  onUpload: (file: File, date: string, notes: string) => Promise<void>; onDelete: (photo: ProgressPhoto) => Promise<void>;
}) {
  const [selected, setSelected] = useState<string[]>([]); const [photoDate, setPhotoDate] = useState(localDate().slice(0, 10)); const [notes, setNotes] = useState('');
  const selectedPhotos = selected.map((id) => photos.find((photo) => photo.id === id)).filter((photo): photo is ProgressPhoto => !!photo);
  return <div className="page-wrap"><PageHeading eyebrow="YOUR PRIVATE SPACE" title={<>See how far <em>you've come.</em></>} description="A personal timeline for your progress photos. Only you can see these images." action={<label className="button button-primary upload-button"><ImagePlus size={17} /> Add a photo<input type="file" accept="image/*" disabled={busy} onChange={async (event) => { const input = event.currentTarget; const file = input.files?.[0]; if (!file) return; await onUpload(file, photoDate, notes); input.value = ''; }} /></label>} />
    <div className="photo-upload-options panel"><div><span className="section-kicker">ADD A MOMENT</span><p>Choose a date and an optional note before selecting a photo.</p></div><label>Date<input type="date" value={photoDate} onChange={(event) => setPhotoDate(event.target.value)} /></label><label className="photo-note-field">Note <span className="label-optional">OPTIONAL</span><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="e.g. First month of training" maxLength={160} /></label><span className="photo-security"><Shield size={14} /> Private to you</span></div>
    <div className="photo-page-heading"><div><span className="section-kicker">YOUR TIMELINE</span><h3>Progress photos <small className="count-pill">{photos.length}</small></h3></div>{photos.length > 1 && <span className="compare-hint">Select two photos to compare</span>}</div>
    {photos.length ? <div className="photo-grid">{photos.map((photo) => <article className={`photo-card ${selected.includes(photo.id) ? 'photo-selected' : ''}`} key={photo.id}><button className="photo-image" onClick={() => setSelected((items) => items.includes(photo.id) ? items.filter((id) => id !== photo.id) : items.length === 2 ? [items[1], photo.id] : [...items, photo.id])} aria-label={`Select photo from ${dateLabel(photo.date)}`}>{photoUrls[photo.id] ? <img src={photoUrls[photo.id]} alt={`Private progress photo from ${dateLabel(photo.date)}`} /> : <span className="photo-placeholder"><Camera size={24} /></span>}<span className="photo-select"><Check size={14} /></span></button><div className="photo-info"><div><strong>{dateLabel(photo.date, { month: 'long', day: 'numeric', year: 'numeric' })}</strong><span>{photo.notes || 'No note'}</span></div><button className="icon-button" title="Delete photo" onClick={() => onDelete(photo)}><X size={16} /></button></div></article>)}</div> : <div className="panel photo-empty"><div className="empty-icon"><Camera size={21} /></div><strong>Your photo timeline starts here</strong><p>Upload photos on your own terms. Images are resized and stored privately.</p><label className="button button-outline upload-button"><ImagePlus size={16} /> Choose a photo<input type="file" accept="image/*" disabled={busy} onChange={async (event) => { const input = event.currentTarget; const file = input.files?.[0]; if (!file) return; await onUpload(file, photoDate, notes); input.value = ''; }} /></label></div>}
    {selectedPhotos.length === 2 && <section className="panel compare-panel"><div className="panel-heading"><div><span className="section-kicker">YOUR OWN COMPARISON</span><h3>Side by side</h3></div><button className="text-button" onClick={() => setSelected([])}>Clear selection <X size={14} /></button></div><div className="compare-grid">{selectedPhotos.map((photo) => <div key={photo.id} className="compare-photo">{photoUrls[photo.id] && <img src={photoUrls[photo.id]} alt={`Photo from ${dateLabel(photo.date)}`} />}<strong>{dateLabel(photo.date, { month: 'long', day: 'numeric', year: 'numeric' })}</strong></div>)}</div><p className="muted">These images are for your own visual comparison. Stride does not assess appearance or body composition.</p></section>}
    <div className="photo-footnote"><Shield size={15} /><span>Photos are stored in a private Firebase Storage path. They are never shared to groups or leaderboards.</span></div>
  </div>;
}

function GroupsPage({ groups, activeGroup, members, uid, busy, onSelect, onCreate, onJoin, onLeave }: {
  groups: Group[]; activeGroup: Group | null; members: GroupMember[]; uid: string; busy: boolean;
  onSelect: (group: Group | null) => void; onCreate: (name: string) => Promise<void>; onJoin: (code: string) => Promise<void>; onLeave: (group: Group) => Promise<void>;
}) {
  const [groupName, setGroupName] = useState(''); const [inviteCode, setInviteCode] = useState(() => new URLSearchParams(location.search).get('join') || ''); const [copied, setCopied] = useState(false);
  const inviteUrl = activeGroup ? `${location.origin}/?join=${activeGroup.inviteCode}` : '';
  async function copyInvite() {
    if (!activeGroup) return;
    try { await navigator.clipboard.writeText(inviteUrl); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { setCopied(false); }
  }
  return <div className="page-wrap"><PageHeading eyebrow="TRAIN WITH YOUR PEOPLE" title={<>Better, <em>together.</em></>} description="Create a private group or join friends with an invite code." />
    <div className="group-actions-grid"><section className="panel group-action-card"><div className="group-action-icon"><Plus size={18} /></div><div><h3>Create a group</h3><p>Start a private space and invite your friends.</p></div><form onSubmit={async (event) => { event.preventDefault(); if (busy || !groupName.trim()) return; await onCreate(groupName); setGroupName(''); }} className="inline-form"><input value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="e.g. Saturday crew" maxLength={48} required /><button className="button button-primary button-compact" disabled={busy}>{busy ? 'Please wait…' : 'Create'}</button></form></section>
      <section className="panel group-action-card"><div className="group-action-icon blue"><Users size={18} /></div><div><h3>Join a group</h3><p>Paste the invitation code your friend shared.</p></div><form onSubmit={async (event) => { event.preventDefault(); if (busy || !inviteCode.trim()) return; await onJoin(inviteCode); setInviteCode(''); }} className="inline-form"><input value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} placeholder="Paste invite code" required /><button className="button button-outline button-compact" disabled={busy}>{busy ? 'Please wait…' : 'Join'}</button></form></section></div>
    {groups.length > 0 && <div className="group-picker">{groups.map((group) => <button key={group.id} className={`group-tab ${activeGroup?.id === group.id ? 'selected' : ''}`} onClick={() => onSelect(group)}><Users size={15} />{group.name}<span>{members.length && activeGroup?.id === group.id ? members.length : ''}</span></button>)}</div>}
    {activeGroup ? <section className="panel group-panel"><div className="panel-heading"><div><span className="section-kicker">PRIVATE FITNESS GROUP</span><h3>{activeGroup.name}</h3></div><div className="group-panel-actions">{activeGroup.ownerUid === uid ? <span className="owner-badge">Group owner</span> : <button className="button button-outline button-compact" disabled={busy} onClick={() => onLeave(activeGroup)}>Leave group</button>}<button className="button button-outline button-compact" onClick={copyInvite}>{copied ? <Check size={15} /> : <Plus size={15} />}{copied ? 'Copied' : 'Copy invite link'}</button></div></div><div className="invite-strip"><div><Shield size={16} /><span>Only people with your invite can join this group.</span></div><code>{activeGroup.inviteCode}</code></div>
      <div className="member-list"><div className="member-list-head"><span>MEMBER</span><span>WORKOUTS</span><span>ACTIVE DAYS</span><span>STREAK</span></div>{members.map((member) => <div className="member-row" key={member.uid}><MemberIdentity member={member} isCurrent={member.uid === uid} />{member.shareProgress ? <><span>{member.sessionsTotal}</span><span>{member.activeDays}</span><span>{member.streakDays} days</span></> : <span className="member-private"><EyeOff size={14} /> Progress private</span>}</div>)}</div>
      <div className="privacy-footnote"><Eye size={14} /> Members choose whether their profile and progress stats appear to this group. Workout details and photos stay private.</div>
    </section> : <div className="panel group-empty"><div className="empty-icon"><Users size={21} /></div><strong>{groups.length ? 'Pick a group to view your crew' : 'Your circle starts here'}</strong><p>Create a group or join one to see shared consistency stats. Your workouts remain private.</p></div>}
  </div>;
}

function MemberIdentity({ member, isCurrent }: { member: GroupMember; isCurrent: boolean }) {
  const displayName = member.shareProfile ? member.displayName : 'Private member';
  return <div className="member-id"><div className={`avatar ${isCurrent ? 'avatar-you' : ''}`}>{member.shareProfile ? displayName.slice(0, 1).toUpperCase() : '?'}</div><span><strong>{displayName}{isCurrent ? ' (you)' : ''}</strong>{member.shareProfile && <small>@{member.username}</small>}</span></div>;
}

function LeaderboardPage({ groups, activeGroup, members, uid, onSelect }: {
  groups: Group[]; activeGroup: Group | null; members: GroupMember[]; uid: string; onSelect: (group: Group | null) => void;
}) {
  const [category, setCategory] = useState<'Active days' | 'Workout sessions' | 'Progress' | 'Streak'>('Active days');
  const [boardPeriod, setBoardPeriod] = useState<'Weekly' | 'Monthly' | 'All time'>('Weekly');
  const score = (member: GroupMember) => category === 'Streak' ? member.streakDays : category === 'Active days' ? boardPeriod === 'Weekly' ? member.weeklyActiveDays : boardPeriod === 'Monthly' ? member.monthlyActiveDays : member.activeDays : category === 'Progress' ? boardPeriod === 'Weekly' ? member.weeklyRecords : boardPeriod === 'Monthly' ? member.monthlyRecords : member.recordsTotal : boardPeriod === 'Weekly' ? member.weeklySessions : boardPeriod === 'Monthly' ? member.monthlySessions : member.sessionsTotal;
  const sorted = [...members.filter((item) => item.shareProgress)].sort((a, b) => score(b) - score(a));
  const value = (member: GroupMember) => category === 'Streak' ? `${member.streakDays} days` : category === 'Active days' ? `${score(member)} active days` : category === 'Progress' ? `${score(member)} bests` : `${score(member)} sessions`;
  const explainer = category === 'Streak' ? 'Consecutive days with a recorded workout, including today or yesterday.' : category === 'Active days' ? `Unique calendar days with at least one workout, ${boardPeriod.toLowerCase()}.` : category === 'Progress' ? `New personal bests, measured within each exercise using its own unit, ${boardPeriod.toLowerCase()}.` : `Number of saved workouts, ${boardPeriod.toLowerCase()}.`;
  return <div className="page-wrap"><PageHeading eyebrow="FRIENDLY COMPETITION" title={<>Your circle, <em>in motion.</em></>} description="Celebrate the habits you build together. Your photos and workout details are never ranked." action={groups.length > 0 ? <select className="group-select" value={activeGroup?.id || ''} onChange={(event) => onSelect(groups.find((group) => group.id === event.target.value) || null)}>{groups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}</select> : undefined} />
    {!groups.length ? <div className="panel group-empty"><div className="empty-icon"><Trophy size={21} /></div><strong>No group leaderboard yet</strong><p>Create or join a group to see how your crew is showing up.</p></div> : <><div className="leader-tabs">{(['Active days', 'Workout sessions', 'Progress', 'Streak'] as const).map((item) => <button className={category === item ? 'selected' : ''} onClick={() => setCategory(item)} key={item}>{item === 'Active days' ? <CalendarDays size={16} /> : item === 'Workout sessions' ? <Dumbbell size={16} /> : item === 'Progress' ? <Trophy size={16} /> : <Flame size={16} />}{item === 'Progress' ? 'Personal bests' : item}</button>)}</div>{category !== 'Streak' && <div className="leader-period">{(['Weekly', 'Monthly', 'All time'] as const).map((item) => <button className={boardPeriod === item ? 'selected' : ''} key={item} onClick={() => setBoardPeriod(item)}>{item}</button>)}</div>}<section className="panel leaderboard-panel"><div className="panel-heading"><div><span className="section-kicker">{category === 'Streak' ? 'CURRENT' : boardPeriod.toUpperCase()} · {activeGroup?.name || 'GROUP'}</span><h3>{category === 'Progress' ? 'Personal bests' : category} leaderboard</h3></div><span className="transparent-badge"><Shield size={13} /> Transparent rankings</span></div><div className="leader-explainer"><CircleHelp size={15} />{explainer}</div>{sorted.length ? <div className="leader-list">{sorted.map((member, index) => <div key={member.uid} className={`leader-row ${member.uid === uid ? 'leader-you' : ''}`}><div className={`rank rank-${index + 1}`}>{index < 3 ? <Trophy size={15} /> : `0${index + 1}`}</div><MemberIdentity member={member} isCurrent={member.uid === uid} /><div className="leader-score"><strong>{value(member)}</strong><span>{category === 'Streak' ? 'Consecutive active days' : boardPeriod === 'Weekly' ? 'Current week' : boardPeriod === 'Monthly' ? 'Current month' : 'Since joining'}</span></div><div className="leader-bar"><i style={{ width: `${Math.max(3, score(member) / Math.max(1, score(sorted[0])) * 100)}%` }} /></div></div>)}</div> : <EmptyState title="No shared stats yet" detail="Group members can opt in to sharing their consistency metrics in Profile & settings." />}</section><p className="privacy-footnote"><Shield size={14} /> Only opted-in members appear. Weight, exercise details, and photos are never included.</p></>}
  </div>;
}

function SettingsPage({ profile, busy, onSave, onLogout }: { profile: UserProfile; busy: boolean; onSave: (updates: Partial<UserProfile>) => Promise<void>; onLogout: () => void }) {
  const [name, setName] = useState(profile.displayName); const [exercise, setExercise] = useState('');
  return <div className="page-wrap"><PageHeading eyebrow="MAKE IT YOURS" title={<>Your profile & <em>settings.</em></>} description="Your account, privacy, and training preferences." />
    <div className="settings-layout"><div className="settings-main">
      <section className="panel settings-card"><div className="settings-title"><div className="settings-icon"><Users size={17} /></div><div><h3>Profile basics</h3><p>Keep your account details up to date.</p></div></div><div className="settings-form"><label>Display name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} /></label><label>Username<input value={`@${profile.username}`} readOnly /></label><label>Email address<input value={profile.email} readOnly /></label><button className="button button-primary button-compact align-right" disabled={busy || name.trim().length < 2} onClick={() => onSave({ displayName: name.trim() })}>{busy ? 'Saving…' : 'Save profile'}</button></div></section>
      <section className="panel settings-card"><div className="settings-title"><div className="settings-icon blue"><Eye size={17} /></div><div><h3>Group privacy</h3><p>Choose what your group can see about you.</p></div></div><div className="privacy-setting"><div><strong>Show my profile</strong><span>Show your display name and username to members of your groups.</span></div><button className={`toggle ${profile.shareProfile ? 'on' : ''}`} role="switch" aria-checked={profile.shareProfile} aria-label="Show profile to groups" disabled={busy} onClick={() => onSave({ shareProfile: !profile.shareProfile })}><i /></button></div><div className="privacy-setting privacy-setting-separated"><div><strong>Share progress stats</strong><span>Workout count, active days, streak, and personal-best count. Your workout log and photos stay private.</span></div><button className={`toggle ${profile.shareProgress ? 'on' : ''}`} role="switch" aria-checked={profile.shareProgress} aria-label="Share progress stats" disabled={busy} onClick={() => onSave({ shareProgress: !profile.shareProgress })}><i /></button></div></section>
      <section className="panel settings-card"><div className="settings-title"><div className="settings-icon"><Dumbbell size={17} /></div><div><h3>Custom exercises</h3><p>Add movements to your personal workout list.</p></div></div><form className="inline-form settings-exercise-form" onSubmit={async (event) => { event.preventDefault(); const next = exercise.trim(); if (!next) return; await onSave({ customExercises: [...new Set([...profile.customExercises, next])] }); setExercise(''); }}><input value={exercise} onChange={(event) => setExercise(event.target.value)} placeholder="Exercise name" maxLength={40} /><button className="button button-outline button-compact">Add exercise</button></form>{profile.customExercises.length > 0 && <div className="tag-list">{profile.customExercises.map((item) => <span className="exercise-tag" key={item}>{item}<button title={`Remove ${item}`} onClick={() => onSave({ customExercises: profile.customExercises.filter((name) => name !== item) })}><X size={13} /></button></span>)}</div>}</section>
      <section className="panel settings-card"><div className="settings-title"><div className="settings-icon warm"><Sun size={17} /></div><div><h3>Appearance</h3><p>Choose the look that feels right for you.</p></div></div><div className="theme-choices"><button className={`theme-choice ${profile.theme === 'dark' ? 'selected' : ''}`} onClick={() => onSave({ theme: 'dark' })}><Moon size={16} /><span>Dark</span>{profile.theme === 'dark' && <Check size={15} />}</button><button className={`theme-choice ${profile.theme === 'light' ? 'selected' : ''}`} onClick={() => onSave({ theme: 'light' })}><Sun size={16} /><span>Light</span>{profile.theme === 'light' && <Check size={15} />}</button></div></section>
    </div><aside className="settings-side"><div className="panel account-card"><div className="avatar avatar-large">{profile.displayName.slice(0, 1).toUpperCase()}</div><h3>{profile.displayName}</h3><span>@{profile.username}</span><div className="account-meta"><span>Member since</span><strong>{dateLabel(profile.createdAt, { month: 'long', year: 'numeric' })}</strong></div><button className="button button-outline button-wide" onClick={onLogout}><LogOut size={16} /> Sign out</button></div><div className="privacy-box"><Shield size={17} /><strong>Your data is yours.</strong><p>Personal workout logs and photos are private to your account. Only opted-in summary stats are shared with groups.</p></div></aside></div>
  </div>;
}

export default App;
