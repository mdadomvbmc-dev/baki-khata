# বাকি খাতা (Baki Khata)

Offline-first dues ledger — Android APK + web, Firebase backend.

## One-time Firebase setup (project: baki-khata-ac45f)
1. Authentication → Sign-in method → enable **Email/Password**.
2. Firestore Database → create database, then Rules → paste `firestore.rules` → Publish.
3. Authentication → Settings → Authorized domains → add your Vercel domain (for the web version).

## Build the APK
1. Create a **public** GitHub repo and push this whole folder to the `main` branch.
2. Actions → "Build Release APK" runs automatically. Download `baki-khata-apk` from the run's Artifacts.
3. Every later push builds a new version; the app finds it via GitHub Releases and updates itself in-app.

## Web version
Import the repo into Vercel (framework: Vite). Same Firebase login = same data as the app.

## Local run
`npm install && npm run dev`
