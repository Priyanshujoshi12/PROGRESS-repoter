# Stride

Stride is a responsive fitness tracker for recording workouts, reviewing progress, keeping private progress photos, and sharing opted-in consistency stats with a private group. It uses Firebase Authentication, Cloud Firestore, and Firebase Storage. No sample workout statistics are bundled into the app.

## Requirements

- Node.js 22.12+ (recommended; Cloud Functions deploy with the supported Node.js 22 runtime)
- A Firebase project with a web app registered
- Firebase Email/Password Authentication, Cloud Firestore, and Storage enabled

## Run locally

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local`.
3. In Firebase Console → Project settings → General → Your apps, copy the web app configuration into `.env.local`.
4. In Firebase Console → Authentication → Sign-in method, enable **Email/Password**.
5. Create a Firestore database and a Storage bucket.
6. Configure Storage CORS origins so authenticated photo reads work in local and deployed browsers. Replace `YOUR_DEPLOYED_HOST` in `storage.cors.json` with your hosting origin, then run:

   ```sh
   gcloud storage buckets update gs://YOUR_STORAGE_BUCKET --cors-file=storage.cors.json
   ```

7. Install Cloud Function dependencies and deploy rules, indexes, Storage rules, and functions from the project directory:

   ```sh
   npm install --prefix functions
   npx firebase deploy --only firestore:rules,firestore:indexes,storage,functions:refreshStatsAfterWorkoutChange,functions:refreshStatsAfterProfileChange,functions:refreshStatsAfterMembershipChange,functions:refreshLeaderboardPeriodsDaily --project YOUR_PROJECT_ID
   ```

   The project ID must match `VITE_FIREBASE_PROJECT_ID`. The Firebase CLI is included as a development dependency. Sign in with `npx firebase login` before deploying. Cloud Functions use Node.js 22; Cloud Functions and the daily leaderboard refresh require a Firebase project on the Blaze plan.

   Deploying the four named Functions avoids removing unrelated Functions that might already exist in the project. If you choose a project with an existing application, review its current Firestore and Storage rules before deployment; this app's rule files replace the active rules.

8. Start the development server with `npm run dev`.

Firebase web config values are public client identifiers, not server secrets. Access is protected by Firebase Authentication and the included Firestore and Storage rules. Never add service-account credentials to this client application.

## Data and privacy

- `users/{uid}`: the owner's profile, preferences, and custom exercise list.
- `users/{uid}/workouts/{workoutId}`: private workout logs and set details.
- `users/{uid}/photos/{photoId}`: private photo metadata.
- `users/{uid}/groupMemberships/{groupId}`: the owner's group index.
- `groups/{inviteCode}`: group name and owner. The random invite code is also the document ID, so a group lookup requires knowing the invite.
- `groups/{inviteCode}/members/{uid}`: group membership and visibility flags.
- `groups/{inviteCode}/publicProfiles/{uid}`: display name and username only when the member opts in to profile visibility.
- `groups/{inviteCode}/stats/{uid}`: opted-in summary metrics, written only by trusted Cloud Functions.
- `usernames/{username}`: username reservation to enforce uniqueness.
- `users/{uid}/progress/{image}.jpg` in Storage: owner-only compressed JPEG photos, capped at 10 MB.

Photos are read with authenticated Storage SDK requests and rendered using temporary object URLs; the app does not save public photo URLs. Workout logs and profile emails are owner-only. Group member documents contain only visibility choices and a UID. Display name and username are kept in a separate collection and removed when profile sharing is off. Opted-in progress summaries also live in a separate collection; turning sharing off removes them, and clients cannot write leaderboard stats directly.

Cloud Functions recalculate summaries from real workout records when workouts, profile visibility, or membership changes, and refresh weekly/monthly windows daily. Never use these rankings as an incentive tied to prizes.

## Features

- Email/password registration and sign-in, session persistence, sign-out, and password reset.
- Workout history with exercise/date filtering, create/edit/delete, sets, reps, weight, duration, RPE, and notes.
- Dashboard with session, active-day, streak, recent activity, and a real-data 14-day chart.
- Four-week activity calendar and exercise-specific weekly/monthly performance reports.
- Weekly/monthly comparison reports with print-to-PDF support.
- Compressed, private progress photos and side-by-side comparison.
- Private groups, random invite links, and opt-in consistency leaderboards.
- Dark and light appearance settings and responsive navigation.

New accounts start with both group-sharing settings turned off. Members can leave groups; group owners currently cannot leave their own group.

## Local emulator testing

The app can connect to the Firebase Emulator Suite when `VITE_FIREBASE_USE_EMULATORS=true`. The emulator project ID used by the security tests is `demo-stride-fitness`; it is a local demo project and must not be used for production deployment.

```sh
npm run test:rules
npm run functions:test
```

`npm run test:rules` starts the Firestore and Storage emulators, runs owner-isolation and invalid-data rules tests, then stops the emulators. For interactive testing, run `npm run emulators` in one terminal and `npm run dev` in another after setting `VITE_FIREBASE_USE_EMULATORS=true` in `.env.local`. Set the other `VITE_FIREBASE_*` values to your registered web app config; the emulator setting routes Auth, Firestore, and Storage calls to localhost.

The Firebase project configuration is intentionally not committed. Live Auth, Firestore, Storage, rules deployment, Cloud Functions deployment, CORS, and Hosting have not been verified without a project and Console access. No composite Firestore indexes are currently required; `firestore.indexes.json` is included so index deployment is reproducible.

## Build and deploy

Run `npm run typecheck`, `npm run test:rules`, `npm run functions:test`, and `npm run build`. For Firebase Hosting, configure `.env.local` and run `npx firebase deploy --only hosting --project YOUR_PROJECT_ID`; the included configuration builds `dist/` and rewrites SPA routes to `index.html`. For another static host, configure the same `VITE_FIREBASE_*` build-time variables and enable equivalent SPA rewrites. Deploy Firestore rules, Storage rules, indexes, and Cloud Functions before opening registration to users.

The application requires a configured Firebase project to exercise authentication and persistence. Cloud behavior cannot be validated until valid project configuration and deployed rules are available.
