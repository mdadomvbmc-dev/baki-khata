# বাকি খাতা (Baki Khata)

Offline-first dues + orders ledger — Android APK, web/PWA (Windows 7 ok), Firebase backend.

## Features
- বাকি: partial payments, promise date, by-customer view, A4 PDF reports, WhatsApp/SMS/call/copy messages
- অর্ডার: customer orders with advance deposits, total price decided later, one receipt (A5 PDF) per order,
  "waiting → arrived (notify customer) → handed over" flow, cancel with refund, due can be moved into the বাকি ledger
- মাল তালিকা: shop's own stock list merged with the items of orders still waiting for goods (all / shop / customers modes; PDF / copy / WhatsApp)
- রিমাইন্ডার: own reminders (time, repeat, alarm, snooze) + automatic "promised to pay today" notices; bell in the header, today's tasks on the dashboard.
  Phone: Android notifications with an alarm sound even when the app is closed. Computer: notification + looping alarm while the app/tab is open.
- Settings: shop info, themes, dark mode, text size, digits, currency, warning days, order message, PIN lock, backup/restore, CSV

## One-time Firebase setup (project: baki-khata-ac45f)
1. Authentication → Sign-in method → enable **Email/Password**.
2. Firestore Database → create database, then Rules → paste `firestore.rules` → Publish (covers entries, orders, stock, meta).
3. Authentication → Settings → Authorized domains → add `<username>.github.io` (web version).

## Build
- Push to `main`: `build.yml` makes the signed APK (artifact + GitHub Release used by in-app update), `web.yml` deploys the web/PWA to GitHub Pages
  (Settings → Pages → Source = GitHub Actions). Repo must be public for in-app updates.
- Updating by ZIP: upload a `.zip` of the project to the repo root → `extract.yml` unpacks it and starts both builds.
  Files inside `.github/` are NOT copied from the zip — upload workflow `.yml` files by hand to `.github/workflows/`
  (v1.5 changed `build.yml`: notification permissions + alarm sound — upload the new one).

## Local run
`npm install && npm run dev`
