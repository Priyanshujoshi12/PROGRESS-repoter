# Final verification

## Result

Local Firebase Emulator Suite integration and browser workflows were exercised. **No production Firebase project is configured or deployed.** Emulator results below must not be interpreted as live-project verification.

## Features exercised

- **Authentication:** Auth Emulator tests passed for account registration, sign-in, sign-out, and password-reset email generation. Browser registration and authenticated sessions were also used. Password-reset email delivery to a real inbox was not tested.
- **Workout records:** Created, edited, and deleted a workout; confirmed a saved record remained after refreshing. Additional workouts were used for actual emulator-backed summary and leaderboard calculations.
- **Photos:** Uploaded private images, confirmed they rendered, exercised side-by-side comparison, and verified upload and deletion in the browser. Firestore/Storage rules tests cover owner-only access. A second account did not see the first account's workout records or photos in the app.
- **Groups and sharing:** Created a group, joined with a second emulator account, left and rejoined, and exercised profile/stat sharing preferences. Cloud Functions updated member summaries from the users' real emulator workouts. A post-leave member-listener permission event no longer displayed an error.
- **Leaderboard and reports:** Viewed weekly active-day rankings for both emulator accounts. Weekly/monthly reports and charts rendered using emulator workout data. These are local-only results.
- **Responsive layout:** Checked the app at a narrow browser viewport; no horizontal overflow was observed in that check.

## Automated checks

| Check | Result |
| --- | --- |
| `npm run test:rules` | Passed: 4 Firestore/Storage rules tests, including private-data isolation and sharing controls. |
| `npm run test:auth` | Passed: 1 Auth Emulator workflow test. |
| `npm run functions:test` | Passed after upgrading to Firebase Admin 14.5.1 and Firebase Functions 7.4.0: 4 statistics tests, including malformed workouts and timezone handling. The package targets Node.js 22; tests ran on the available Node.js 24 host. |
| `npm run typecheck` | Passed after the last UI change and dependency lockfile update. |
| `npm run build` | Passed after the dependency lockfile update. |
| Lint | Not run: the project has no lint script or configured linter. |
| Production dependency audits | Passed: 0 vulnerabilities for both the app (`npm audit --omit=dev`) and Functions (`npm audit --omit=dev --prefix functions`). |

The Firebase Functions emulator loaded Firestore triggers and updated summaries. Its scheduled daily refresh was not exercised because the Pub/Sub emulator was not running.
The emulator host runtime was Node.js 24. For production deployment, the Functions runtime has been updated to Node.js 22 because Google decommissioned Node.js 20 on October 30, 2026. Deployment on Node.js 22 remains unverified.

## Security verification

- Firestore and Storage Emulator rules tests passed for user ownership and group-sharing access boundaries.
- Group profiles and summary stats are opt-in and stored separately from private workouts and photo metadata. Clients cannot write group summary documents directly.
- Browser checks confirmed that one test account did not see another account's personal workout log or photos. The rule tests provide the stronger authorization check.
- This does **not** establish production security until these rules and functions are deployed to the intended Firebase project and checked there.

## Firebase deployment

**Not deployed.** The workspace has no `.firebaserc`, `.env.local`, or authenticated Firebase CLI session; the only project used for testing was the local demo project `demo-stride-fitness`. `gcloud` is not installed, so Storage CORS is not configured. No production credentials were invented or used.

## Remaining blockers and manual steps

1. Create or select the Firebase project and register a web app. A new, empty production project is safest. If choosing a project with existing app data, first review and back up its currently deployed Firestore/Storage rules and Functions: deploying this app replaces the active rules. The deployment does not delete Firestore documents or Storage objects.
2. Enable Email/Password in Firebase Authentication; create Firestore and a Cloud Storage bucket in the desired region.
3. Configure the web app values from Firebase Console in a local `.env.local` using the variable names in `.env.example`. Set `VITE_FIREBASE_USE_EMULATORS=false`. Do not send service-account private keys, passwords, or `.env.local` contents in chat.
4. Sign in to Firebase CLI locally with `npx firebase login`. Confirm the project ID matches `VITE_FIREBASE_PROJECT_ID`.
5. Install Google Cloud CLI (`gcloud`), replace the CORS placeholder with the deployed site origin in `storage.cors.json`, then apply the CORS file to the project's Storage bucket using the command in `README.md`.
6. Use a Blaze-plan project for Cloud Functions and the daily scheduled refresh, then deploy Firestore rules, indexes, Storage rules, and Functions:

   ```sh
   npx firebase deploy --only firestore:rules,firestore:indexes,storage,functions:refreshStatsAfterWorkoutChange,functions:refreshStatsAfterProfileChange,functions:refreshStatsAfterMembershipChange,functions:refreshLeaderboardPeriodsDaily --project YOUR_PROJECT_ID
   ```

   The command deploys only this app's named Functions, not unrelated project Functions. It replaces the active Firestore and Storage rules; review any existing rules before using a non-empty project.
7. Build and deploy Hosting (or configure the selected static host) with the production web-app settings. Then repeat authentication, two-account privacy, storage, group, and leaderboard checks against that live project.

Known limitation: group owners cannot currently leave their own group. Production email delivery, scheduled-function execution, production deployment, and live two-account isolation remain unverified.
