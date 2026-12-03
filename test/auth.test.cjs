const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase/app');
const {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} = require('firebase/auth');

const projectId = 'demo-stride-fitness';
const app = initializeApp({
  apiKey: 'demo-api-key',
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  appId: '1:123456789:web:emulator-test',
}, 'auth-emulator-test');
const auth = getAuth(app);

before(() => {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
});

after(async () => {
  await signOut(auth);
  await deleteApp(app);
});

test('Auth Emulator registers distinct users, signs in and out, and issues recovery email', async () => {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const firstEmail = `first-${suffix}@example.test`;
  const secondEmail = `second-${suffix}@example.test`;
  const password = 'Test-only-Password-984!';
  const first = await createUserWithEmailAndPassword(auth, firstEmail, password);
  const firstUid = first.user.uid;

  await signOut(auth);
  assert.equal(auth.currentUser, null);
  const signedIn = await signInWithEmailAndPassword(auth, firstEmail, password);
  assert.equal(signedIn.user.uid, firstUid);

  await sendPasswordResetEmail(auth, firstEmail);
  const resetResponse = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/oobCodes`);
  assert.equal(resetResponse.ok, true);
  const { oobCodes } = await resetResponse.json();
  assert.ok(oobCodes.some((item) => item.email === firstEmail && item.requestType === 'PASSWORD_RESET'));

  await signOut(auth);
  const second = await createUserWithEmailAndPassword(auth, secondEmail, password);
  assert.notEqual(second.user.uid, firstUid);
  await signOut(auth);
  assert.equal(auth.currentUser, null);
});
