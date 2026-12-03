export interface WorkoutSet {
  reps: number;
  weightKg: number;
  durationMinutes: number;
  distanceKm: number;
}

export interface Workout {
  id: string;
  exercise: string;
  date: string;
  sets: WorkoutSet[];
  rpe: number | null;
  notes: string;
}

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  email: string;
  createdAt: string;
  timeZone: string;
  photoPath: string;
  shareProfile: boolean;
  shareProgress: boolean;
  theme: 'dark' | 'light';
  customExercises: string[];
}

export interface Group {
  id: string;
  name: string;
  ownerUid: string;
  inviteCode: string;
}

export interface GroupMember {
  uid: string;
  displayName: string;
  username: string;
  shareProfile: boolean;
  shareProgress: boolean;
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

export interface ProgressPhoto {
  id: string;
  storagePath: string;
  date: string;
  notes: string;
}
