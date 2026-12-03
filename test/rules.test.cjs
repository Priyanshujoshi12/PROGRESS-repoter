const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} = require('@firebase/rules-unit-testing');
const {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} = require('firebase/firestore');
const { deleteObject, getBytes, ref, uploadBytes } = require('firebase/storage');

const projectId = 'demo-stride-fitness';
let environment;

before(async () => {
  environment = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'),
    },
    storage: {
      host: '127.0.0.1',
      port: 9199,
      rules: readFileSync(resolve(__dirname, '../storage.rules'), 'utf8'),
    },
  });
});

after(async () => {
  await environment?.cleanup();
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.clearStorage();
});

test('workouts are owner-only and reject malformed performance values', async () => {
  const owner = environment.authenticatedContext('alice').firestore();
  const other = environment.authenticatedContext('bob').firestore();
  const workoutRef = doc(owner, 'users/alice/workouts/session-1');
  const validWorkout = {
    exercise: 'Bench press',
    date: '2026-12-03T10:00:00.000Z',
    sets: [{ reps: 8, weightKg: 25, durationMinutes: 0, distanceKm: 0 }],
    rpe: 7,
    notes: '',
    updatedAt: serverTimestamp(),
  };

  await assertSucceeds(setDoc(workoutRef, validWorkout));
  await assertFails(getDoc(doc(other, 'users/alice/workouts/session-1')));
  await assertFails(setDoc(doc(other, 'users/alice/workouts/forged'), validWorkout));
  await assertFails(setDoc(doc(owner, 'users/alice/workouts/empty-sets'), {
    ...validWorkout,
    sets: [],
    updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(owner, 'users/alice/workouts/invalid-date'), {
    ...validWorkout,
    date: 'not-a-date',
    updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(owner, 'users/alice/workouts/invalid-rpe'), {
    ...validWorkout,
    rpe: 11,
    updatedAt: serverTimestamp(),
  }));
});

test('private profiles and photos cannot be read across accounts', async () => {
  const owner = environment.authenticatedContext('alice').firestore();
  const other = environment.authenticatedContext('bob').firestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, 'users/alice/photos/photo-1'), {
      id: 'photo-1',
      storagePath: 'users/alice/progress/photo-1.jpg',
      date: '2026-12-03',
      notes: '',
    });
    await setDoc(doc(adminDb, 'users/alice/workouts/session-private'), {
      exercise: 'Squats',
      date: '2026-12-03T10:00:00.000Z',
      sets: [{ reps: 5, weightKg: 40, durationMinutes: 0, distanceKm: 0 }],
      rpe: null,
      notes: '',
      updatedAt: new Date(),
    });
  });
  await assertSucceeds(getDoc(doc(owner, 'users/alice/photos/photo-1')));
  await assertFails(getDoc(doc(other, 'users/alice/photos/photo-1')));
  await assertSucceeds(getDoc(doc(owner, 'users/alice/workouts/session-private')));
  await assertFails(getDoc(doc(other, 'users/alice/workouts/session-private')));
  await assertFails(getDoc(doc(other, 'users/alice')));
});

test('progress photos are limited to their owner in Storage', async () => {
  const ownerStorage = environment.authenticatedContext('alice').storage();
  const otherStorage = environment.authenticatedContext('bob').storage();
  const image = new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' });
  const ownerPhoto = ref(ownerStorage, 'users/alice/progress/photo-1.jpg');

  await assertSucceeds(uploadBytes(ownerPhoto, image, { contentType: 'image/jpeg' }));
  await assertSucceeds(getBytes(ownerPhoto));
  await assertFails(getBytes(ref(otherStorage, 'users/alice/progress/photo-1.jpg')));
  await assertFails(uploadBytes(ref(otherStorage, 'users/alice/progress/forged.jpg'), image, { contentType: 'image/jpeg' }));
  await assertSucceeds(deleteObject(ownerPhoto));
});

test('group summaries require live opt-in and membership, and members can leave', async () => {
  const ownerDb = environment.authenticatedContext('owner').firestore();
  const memberDb = environment.authenticatedContext('member').firestore();
  const outsiderDb = environment.authenticatedContext('outsider').firestore();
  const groupId = 'group-1';
  const createdAt = '2026-12-03T10:00:00.000Z';
  const profile = (uid, username) => ({
    uid,
    username,
    displayName: username,
    email: `${username}@example.test`,
    createdAt,
    photoPath: '',
    shareProfile: true,
    shareProgress: true,
    theme: 'dark',
    customExercises: [],
  });

  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, 'users/owner'), profile('owner', 'owner'));
    await setDoc(doc(adminDb, 'users/member'), profile('member', 'member'));
  });

  await runTransaction(ownerDb, async (transaction) => {
    transaction.set(doc(ownerDb, `groups/${groupId}`), {
      id: groupId,
      name: 'Test group',
      ownerUid: 'owner',
      inviteCode: groupId,
      createdAt,
    });
    transaction.set(doc(ownerDb, `groups/${groupId}/members/owner`), {
      uid: 'owner',
      shareProfile: true,
      shareProgress: true,
    });
    transaction.set(doc(ownerDb, `users/owner/groupMemberships/${groupId}`), { joinedAt: createdAt });
  });

  await runTransaction(memberDb, async (transaction) => {
    transaction.set(doc(memberDb, `groups/${groupId}/members/member`), {
      uid: 'member',
      shareProfile: true,
      shareProgress: true,
    });
    transaction.set(doc(memberDb, `users/member/groupMemberships/${groupId}`), { joinedAt: createdAt });
  });

  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), `groups/${groupId}/publicProfiles/member`), {
      uid: 'member',
      displayName: 'member',
      username: 'member',
      shareProfile: true,
    });
    await setDoc(doc(context.firestore(), `groups/${groupId}/stats/member`), {
      sessionsTotal: 3,
      shareProgress: true,
    });
  });

  await assertSucceeds(getDoc(doc(ownerDb, `groups/${groupId}/publicProfiles/member`)));
  await assertSucceeds(getDoc(doc(ownerDb, `groups/${groupId}/stats/member`)));
  await assertFails(getDoc(doc(outsiderDb, `groups/${groupId}/stats/member`)));
  await assertFails(setDoc(doc(memberDb, `groups/${groupId}/stats/member`), { sessionsTotal: 999, shareProgress: true }));

  await updateDoc(doc(memberDb, 'users/member'), { shareProgress: false });
  await assertFails(getDoc(doc(ownerDb, `groups/${groupId}/stats/member`)));

  await updateDoc(doc(memberDb, 'users/member'), { shareProfile: false });
  await assertFails(getDoc(doc(ownerDb, `groups/${groupId}/publicProfiles/member`)));

  await runTransaction(memberDb, async (transaction) => {
    transaction.delete(doc(memberDb, `groups/${groupId}/members/member`));
    transaction.delete(doc(memberDb, `users/member/groupMemberships/${groupId}`));
  });
  await assertFails(getDoc(doc(ownerDb, `groups/${groupId}/stats/member`)));
});
