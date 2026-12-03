import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { calculateStats, type WorkoutDocument } from './stats.js';

initializeApp();
const db = getFirestore();

interface Profile {
  displayName: string;
  username: string;
  shareProfile: boolean;
  shareProgress: boolean;
  timeZone?: string;
}

async function refreshGroupMember(uid: string, groupId: string) {
  const profileRef = db.doc(`users/${uid}`);
  const membershipRef = db.doc(`users/${uid}/groupMemberships/${groupId}`);
  const memberRef = db.doc(`groups/${groupId}/members/${uid}`);
  const publicProfileRef = db.doc(`groups/${groupId}/publicProfiles/${uid}`);
  const statsRef = db.doc(`groups/${groupId}/stats/${uid}`);
  const [profileSnapshot, membershipSnapshot] = await Promise.all([profileRef.get(), membershipRef.get()]);
  if (!membershipSnapshot.exists) {
    await Promise.all([memberRef.delete(), publicProfileRef.delete(), statsRef.delete()]);
    return;
  }
  if (!profileSnapshot.exists) return;

  const profile = profileSnapshot.data() as Profile;
  const batch = db.batch();
  batch.set(memberRef, {
    uid,
    shareProfile: profile.shareProfile,
    shareProgress: profile.shareProgress,
  });
  if (profile.shareProfile) {
    batch.set(publicProfileRef, { uid, displayName: profile.displayName, username: profile.username, shareProfile: true });
  } else {
    batch.delete(publicProfileRef);
  }
  if (profile.shareProgress) {
    const workouts = await db.collection(`users/${uid}/workouts`).get();
    batch.set(statsRef, {
      ...calculateStats(workouts.docs.map((item) => item.data() as WorkoutDocument), new Date(), profile.timeZone || 'UTC'),
      shareProgress: true,
    });
  } else {
    batch.delete(statsRef);
  }
  await batch.commit();
}

async function refreshAllGroupMembers(uid: string) {
  const memberships = await db.collection(`users/${uid}/groupMemberships`).get();
  await Promise.all(memberships.docs.map((membership) => refreshGroupMember(uid, membership.id)));
}

export const refreshStatsAfterWorkoutChange = onDocumentWritten(
  'users/{uid}/workouts/{workoutId}',
  async (event) => {
    await refreshAllGroupMembers(event.params.uid);
  },
);

export const refreshStatsAfterProfileChange = onDocumentWritten(
  'users/{uid}',
  async (event) => {
    if (!event.data?.after.exists) return;
    const before = event.data.before.data() as Profile | undefined;
    const after = event.data.after.data() as Profile;
    if (!before || before.displayName !== after.displayName || before.username !== after.username || before.shareProfile !== after.shareProfile || before.shareProgress !== after.shareProgress || before.timeZone !== after.timeZone) {
      await refreshAllGroupMembers(event.params.uid);
    }
  },
);

export const refreshStatsAfterMembershipChange = onDocumentWritten(
  'users/{uid}/groupMemberships/{groupId}',
  async (event) => {
    await refreshGroupMember(event.params.uid, event.params.groupId);
  },
);

export const refreshLeaderboardPeriodsDaily = onSchedule('every day 00:15', async () => {
  const members = await db.collectionGroup('members').get();
  await Promise.all(members.docs.map((member) => {
    const path = member.ref.path.split('/');
    return refreshGroupMember(path[3], path[1]);
  }));
});
