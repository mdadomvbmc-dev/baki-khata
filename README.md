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

## Web version / PWA (Windows 7 desktop-এও চলে)
- **GitHub Pages:** Repo → Settings → Pages → Source = **GitHub Actions**. Every push to `main` deploys via `web.yml`.
  (Vercel also works: import the repo, framework = Vite.) Same Firebase login = same data as the app.
- Open the site in Chrome/Edge → click **⬇ ইনস্টল** (top bar / Settings), or the install icon in the address bar. It then opens as a normal desktop app and works offline.
- Firebase Console → Authentication → Settings → Authorized domains → add `<username>.github.io`.
- Windows 7: last supported browsers are Chrome/Edge 109 (both can install PWAs). Firefox cannot install PWAs on desktop.

## Updating by ZIP
Upload a `.zip` of the project to the repo root → `extract.yml` unpacks it, then starts `build.yml` (APK) and `web.yml` (web/PWA).
Files inside `.github/` are NOT copied from the zip — upload workflow `.yml` files by hand to `.github/workflows/`.

## Local run
`npm install && npm run dev`

## v1.2 — Orders & purchase list
- **অর্ডার tab:** customer name + phone, several items, advance (জমা), price can be set later, payments history, status (অপেক্ষায় → মাল এসেছে → সম্পন্ন), one receipt (A5 PDF) per order, call / WhatsApp / SMS buttons. At handover any remaining due can be moved to the dues book.
- **মাল tab:** the shop's own wanted items + items of waiting customer orders, merged into one list (PDF / copy / WhatsApp).
- Stored in Firestore under `users/{uid}/orders` and `users/{uid}/stock` (covered by the existing rules). Backup/restore includes both.
- **Refund / cancel:** advance larger than the price -> "to refund" with a refund button. Goods not available -> "অর্ডার বাতিল": the advance is returned now or later (it stays on the dashboard "refund" reminder until given back) and the order's items leave the purchase list.
