import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, runTransaction,
  onSnapshot, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword, deleteUser, sendPasswordResetEmail, signInWithEmailAndPassword,
  signOut, updateProfile, type User,
} from 'firebase/auth';
import {
  deleteObject, getBlob, ref, uploadBytes,
} from 'firebase/storage';
import { requireFirebase } from './firebase';
import type { Group, GroupMember, ProgressPhoto, UserProfile, Workout } from './types';

const userRef = (uid: string) => doc(requireFirebase().db, 'users', uid);

export async function register(email: string, password: string, username: string, displayName: string) {
  const { auth, db } = requireFirebase();
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  const cleanUsername = username.trim().toLowerCase();
  try {
    await updateProfile(credential.user, { displayName: displayName.trim() });
    await runTransaction(db, async (transaction) => {
      const usernameRef = doc(db, 'usernames', cleanUsername);
      const usernameDoc = await transaction.get(usernameRef);
      if (usernameDoc.exists()) throw new Error('That username is already taken.');
      transaction.set(usernameRef, { uid: credential.user.uid });
      transaction.set(userRef(credential.user.uid), {
        uid: credential.user.uid,
        username: cleanUsername,
        displayName: displayName.trim(),
        email: credential.user.email ?? email,
        createdAt: new Date().toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        photoPath: '',
        shareProfile: false,
        shareProgress: false,
        theme: 'dark',
        customExercises: [],
      } satisfies UserProfile);
    });
  } catch (error) {
    await deleteUser(credential.user);
    throw error;
  }
  return credential.user;
}

export const login = (email: string, password: string) =>
  signInWithEmailAndPassword(requireFirebase().auth, email, password);
export const logout = () => signOut(requireFirebase().auth);
export const resetPassword = (email: string) => sendPasswordResetEmail(requireFirebase().auth, email);

export async function getProfile(uid: string): Promise<UserProfile> {
  const snapshot = await getDoc(userRef(uid));
  if (!snapshot.exists()) throw new Error('Your profile could not be found.');
  const profile = snapshot.data() as UserProfile;
  const timeZone = profile.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if (!profile.timeZone) await updateDoc(userRef(uid), { timeZone });
  return { ...profile, timeZone };
}

export async function updateUserProfile(uid: string, updates: Partial<UserProfile>) {
  const { db } = requireFirebase();
  await updateDoc(userRef(uid), updates);
  if (updates.shareProfile === false || updates.shareProgress === false) {
    const memberships = await getDocs(collection(db, 'users', uid, 'groupMemberships'));
    await Promise.all(memberships.docs.map(async (membership) => {
      const removals = [];
      if (updates.shareProfile === false) removals.push(deleteDoc(doc(db, 'groups', membership.id, 'publicProfiles', uid)));
      if (updates.shareProgress === false) removals.push(deleteDoc(doc(db, 'groups', membership.id, 'stats', uid)));
      await Promise.all(removals);
    }));
  }
}

export async function getWorkouts(uid: string): Promise<Workout[]> {
  const { db } = requireFirebase();
  const snapshot = await getDocs(query(collection(db, 'users', uid, 'workouts'), orderBy('date', 'desc'), limit(300)));
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as Workout);
}

export async function saveWorkout(uid: string, workout: Omit<Workout, 'id'>, id?: string) {
  validateWorkout(workout);
  const { db } = requireFirebase();
  const ref = id ? doc(db, 'users', uid, 'workouts', id) : doc(collection(db, 'users', uid, 'workouts'));
  await setDoc(ref, { ...workout, updatedAt: serverTimestamp() });
}

function validateWorkout(workout: Omit<Workout, 'id'>) {
  const validNumber = (value: number, max: number) => Number.isFinite(value) && value >= 0 && value <= max;
  const validDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(workout.date) && Number.isFinite(Date.parse(workout.date));
  if (!workout.exercise.trim() || workout.exercise.length > 80 || !validDate ||
    !Array.isArray(workout.sets) || workout.sets.length === 0 || workout.sets.length > 30 ||
    !workout.sets.every((set) =>
      Number.isInteger(set.reps) && validNumber(set.reps, 1000) &&
      validNumber(set.weightKg, 1500) && validNumber(set.durationMinutes, 1440) &&
      validNumber(set.distanceKm, 1000) &&
      (set.reps > 0 || set.weightKg > 0 || set.durationMinutes > 0 || set.distanceKm > 0)) ||
    (workout.rpe !== null && (!Number.isInteger(workout.rpe) || workout.rpe < 1 || workout.rpe > 10)) ||
    typeof workout.notes !== 'string' || workout.notes.length > 280) {
    throw new Error('Check the workout details and try again.');
  }
}

export async function removeWorkout(uid: string, id: string) {
  await deleteDoc(doc(requireFirebase().db, 'users', uid, 'workouts', id));
}

export async function listGroups(uid: string): Promise<Group[]> {
  const { db } = requireFirebase();
  const membershipSnapshot = await getDocs(collection(db, 'users', uid, 'groupMemberships'));
  const groupSnapshots = await Promise.all(membershipSnapshot.docs.map((item) => getDoc(doc(db, 'groups', item.id))));
  return groupSnapshots.filter((item) => item.exists()).map((item) => ({ id: item.id, ...item.data() }) as Group);
}

function randomInviteCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
}

export async function createGroup(uid: string, profile: UserProfile, name: string): Promise<Group> {
  const { db } = requireFirebase();
  const id = randomInviteCode();
  const group = { id, name: name.trim(), ownerUid: uid, inviteCode: id };
  await runTransaction(db, async (transaction) => {
    transaction.set(doc(db, 'groups', id), { ...group, createdAt: new Date().toISOString() });
    transaction.set(doc(db, 'groups', id, 'members', uid), memberFromProfile(profile));
    transaction.set(doc(db, 'users', uid, 'groupMemberships', id), { joinedAt: new Date().toISOString() });
  });
  return group;
}

export async function joinGroup(uid: string, profile: UserProfile, inviteCode: string): Promise<Group> {
  const { db } = requireFirebase();
  const id = inviteCode.trim().toLowerCase();
  const groupRef = doc(db, 'groups', id);
  const snapshot = await getDoc(groupRef);
  if (!snapshot.exists() || snapshot.data().inviteCode !== id) throw new Error('We could not find a group with that invite code.');
  if ((await getDoc(doc(db, 'users', uid, 'groupMemberships', id))).exists()) return { id, ...snapshot.data() } as Group;
  await runTransaction(db, async (transaction) => {
    transaction.set(doc(db, 'groups', id, 'members', uid), memberFromProfile(profile));
    transaction.set(doc(db, 'users', uid, 'groupMemberships', id), { joinedAt: new Date().toISOString() });
  });
  return { id, ...snapshot.data() } as Group;
}

export async function leaveGroup(uid: string, groupId: string) {
  const { db } = requireFirebase();
  await runTransaction(db, async (transaction) => {
    const groupRef = doc(db, 'groups', groupId);
    const groupSnapshot = await transaction.get(groupRef);
    if (!groupSnapshot.exists()) throw new Error('This group is no longer available.');
    if (groupSnapshot.data().ownerUid === uid) throw new Error('Group owners cannot leave their group yet.');
    transaction.delete(doc(db, 'groups', groupId, 'members', uid));
    transaction.delete(doc(db, 'users', uid, 'groupMemberships', groupId));
  });
}

function memberFromProfile(profile: UserProfile): Pick<GroupMember, 'uid' | 'shareProfile' | 'shareProgress'> {
  return {
    uid: profile.uid, shareProfile: profile.shareProfile, shareProgress: profile.shareProgress,
  };
}

export function subscribeGroupMembers(groupId: string, onMembers: (members: GroupMember[]) => void, onError: (error: Error) => void) {
  const { db } = requireFirebase();
  const members = new Map<string, Record<string, unknown>>();
  const profiles = new Map<string, Record<string, unknown>>();
  const stats = new Map<string, Record<string, unknown>>();
  const detailUnsubs = new Map<string, { profile?: () => void; stats?: () => void }>();
  let memberSnapshotReady = false;
  const emit = () => { if (memberSnapshotReady) onMembers(mapGroupMembers(members, profiles, stats)); };
  const reportMemberError = (error: Error & { code?: string }) => {
    if (error.code === 'permission-denied') {
      members.clear();
      profiles.clear();
      stats.clear();
      memberSnapshotReady = true;
      emit();
      return;
    }
    onError(error);
  };
  const reportDetailError = (uid: string, kind: 'profile' | 'stats') => (error: Error & { code?: string }) => {
    if (error.code === 'permission-denied') {
      (kind === 'profile' ? profiles : stats).delete(uid);
      emit();
      return;
    }
    onError(error);
  };
  const unsubscribeMembers = onSnapshot(collection(db, 'groups', groupId, 'members'), (snapshot) => {
    members.clear();
    snapshot.docs.forEach((item) => members.set(item.id, item.data()));
    memberSnapshotReady = true;
    for (const [uid, unsubscribers] of detailUnsubs) {
      if (!members.has(uid)) {
        unsubscribers.profile?.();
        unsubscribers.stats?.();
        detailUnsubs.delete(uid);
        profiles.delete(uid);
        stats.delete(uid);
      }
    }
    for (const [uid, member] of members) {
      const current = detailUnsubs.get(uid) || {};
      if (member.shareProfile === true && !current.profile) {
        current.profile = onSnapshot(doc(db, 'groups', groupId, 'publicProfiles', uid), (snapshot) => {
          if (snapshot.exists()) profiles.set(uid, snapshot.data());
          else profiles.delete(uid);
          emit();
        }, reportDetailError(uid, 'profile'));
      } else if (member.shareProfile !== true && current.profile) {
        current.profile();
        current.profile = undefined;
        profiles.delete(uid);
      }
      if (member.shareProgress === true && !current.stats) {
        current.stats = onSnapshot(doc(db, 'groups', groupId, 'stats', uid), (snapshot) => {
          if (snapshot.exists()) stats.set(uid, snapshot.data());
          else stats.delete(uid);
          emit();
        }, reportDetailError(uid, 'stats'));
      } else if (member.shareProgress !== true && current.stats) {
        current.stats();
        current.stats = undefined;
        stats.delete(uid);
      }
      detailUnsubs.set(uid, current);
    }
    emit();
  }, reportMemberError);
  return () => {
    unsubscribeMembers();
    detailUnsubs.forEach((unsubscribers) => {
      unsubscribers.profile?.();
      unsubscribers.stats?.();
    });
  };
}

function mapGroupMembers(
  members: Map<string, Record<string, unknown>>,
  profiles: Map<string, Record<string, unknown>>,
  stats: Map<string, Record<string, unknown>>,
): GroupMember[] {
  return [...members].map(([uid, identity]) => {
    const publicProfile = profiles.get(uid);
    return {
      uid,
      displayName: (publicProfile?.displayName as string) || 'Private member',
      username: (publicProfile?.username as string) || '',
      shareProfile: identity.shareProfile === true,
      shareProgress: identity.shareProgress === true,
      sessionsTotal: 0, activeDays: 0, streakDays: 0, weeklySessions: 0, weeklyActiveDays: 0,
      monthlySessions: 0, monthlyActiveDays: 0, recordsTotal: 0, weeklyRecords: 0, monthlyRecords: 0,
      ...(stats.get(uid) || {}),
    } as GroupMember;
  });
}

export async function savePhoto(uid: string, image: File, date: string, notes: string): Promise<ProgressPhoto> {
  const { storage, db } = requireFirebase();
  const id = crypto.randomUUID();
  const blob = await optimizeImage(image);
  const storagePath = `users/${uid}/progress/${id}.jpg`;
  await uploadBytes(ref(storage, storagePath), blob, { contentType: 'image/jpeg' });
  const photo = { id, storagePath, date, notes };
  try {
    await setDoc(doc(db, 'users', uid, 'photos', id), photo);
  } catch (error) {
    try {
      await deleteObject(ref(storage, storagePath));
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Photo details could not be saved, and the uploaded image could not be cleaned up.');
    }
    throw error;
  }
  return photo;
}

export async function getPhotos(uid: string): Promise<ProgressPhoto[]> {
  const { db } = requireFirebase();
  const snapshot = await getDocs(query(collection(db, 'users', uid, 'photos'), orderBy('date', 'desc')));
  return snapshot.docs.map((item) => item.data() as ProgressPhoto);
}

export async function loadPrivatePhoto(path: string): Promise<string> {
  const blob = await getBlob(ref(requireFirebase().storage, path));
  return URL.createObjectURL(blob);
}

export async function removePhoto(uid: string, photo: ProgressPhoto) {
  const { db, storage } = requireFirebase();
  await deleteObject(ref(storage, photo.storagePath));
  await deleteDoc(doc(db, 'users', uid, 'photos', photo.id));
}

async function optimizeImage(file: File): Promise<Blob> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare this image for upload.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not compress this image.')), 'image/jpeg', 0.82));
  } finally {
    URL.revokeObjectURL(source);
  }
}

export function subscribeToAuth(onUser: (user: User | null) => void) {
  return requireFirebase().auth.onAuthStateChanged(onUser);
}
