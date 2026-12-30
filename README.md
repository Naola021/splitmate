# SplitMate — Shared Expense Management Web App

A responsive web application built primarily with **HTML5, CSS3, and modular JavaScript (ES Modules)** — zero build step and zero runtime npm dependencies — implementing the **SplitMate** project proposal.

> **Important Scope Note:** SplitMate tracks and calculates shared expenses and repayments completed outside the app. It does **not** collect, hold, or transfer real money.

## Multi-Device Real-Time Sync & Live Notifications

SplitMate supports **two real-time sync modes** out of the box:

### 1. Built-In Live Sync Server (Default — Zero Setup)
When running `npm start`, `server.js` provides:
- **Persistent JSON Database** at `.data/splitmate-db.json` (gitignored).
- **Atomic Action API** (`POST /api/action`) so concurrent edits from different devices never overwrite each other.
- **Server-Sent Events (`GET /api/events`)** pushing instant balance updates, live toasts, unread notification badges, and connected device counts (`Live · N devices`) across all open tabs and devices.
- **Optional Browser Push Alerts** via the Notifications Bell or **Profile → Sync & Live Notifications**.

To test across phones and laptops on the same Wi-Fi network:
```powershell
$env:HOST="0.0.0.0"; npm start
```
Then open the printed LAN URL (`http://<your-ip>:3000`) on each device and sign in as different members (e.g., **Nahum** on laptop, **Sara** on phone).

### 2. Deploy to Vercel + Supabase Postgres (Production Cloud)
1. Create a Supabase project at <https://supabase.com> and run [`supabase/schema.sql`](supabase/schema.sql) in **Supabase SQL Editor**.
2. Deploy to Vercel (via GitHub import or `npx vercel --prod`), and add these **Environment Variables** in **Vercel Project Settings → Environment Variables**:
   - `SUPABASE_URL` — your Supabase project URL (`https://<id>.supabase.co`)
   - `SUPABASE_SERVICE_ROLE_KEY` — your Supabase `service_role` key (server-side only, never exposed to browsers)
3. Redeploy or visit your Vercel URL — SplitMate automatically detects Supabase via `/api/state` and seeds the sample groups on first request.

### 3. Firebase Auth + Cloud Firestore (Alternative Cloud Sync)
1. Create a Firebase project at <https://console.firebase.google.com> and enable **Authentication → Email/Password** and **Cloud Firestore**.
2. Copy `js/firebase-config.example.js` to `js/firebase-config.js` (gitignored) and paste your Firebase web config.
3. Deploy the included security rules and auth config:
   ```bash
   npx -y firebase-tools@latest deploy --only firestore:rules,auth
   ```

## Quick Start

```bash
npm start
```

Then open **http://127.0.0.1:3000** in your browser.

### Checks & Tests

```bash
npm run check   # Node syntax checks across server + all JS modules
npm test        # Unit tests for split calculations, rounding, balances & debt simplification
```

## Demo Accounts (Password: `demo1234`)

| Account | Email | Role | Highlights |
| :--- | :--- | :--- | :--- |
| **Nahum Tesfaye** | `nahum@splitmate.et` | Member / Organizer | `+500.00 ETB` in *University Friends* (exact proposal example) |
| **Dawit Bekele (Friend A)** | `dawit@splitmate.et` | Member / Organizer | `−100.00 ETB` in *University Friends*, organizer of *Bole Apartment* |
| **Sara Alemayehu (Friend B)** | `sara@splitmate.et` | Member / Organizer | `−400.00 ETB` in *University Friends*, organizer of *Lake Hawassa Trip* |
| **System Admin** | `admin@splitmate.et` | System Admin | Account status console (cannot alter group expense records) |

> **Try Invite Code Join:** Sign in as **Nahum**, click **Join with Code**, and enter **`TRIP-881`** to join *Lake Hawassa Trip*.

## Implemented Proposal Features

- **User Registration, Login & Profile**: Sign up, sign in with show/hide password toggle, edit name/phone/avatar color, change password, account-level admin status console.
- **Group Creation & Member Management**: Create groups with visual category tiles, auto-generated invite codes (`UNIV-402`), one-click copy, join by code, add existing or invited friends, edit group info (creator), remove settled members (balance `0.00` guard).
- **Expense Recording**: Description, amount in **Birr (ETB)**, date, category (`Food & Groceries`, `Rent & Housing`, `Transport`, `Utilities & WiFi`, `Entertainment`, `Other`), payer, optional notes. Edit & delete restricted to the expense creator.
- **Equal & Custom Expense Splitting**: Integer-santim calculation engine (`js/math.js`) guarantees zero floating-point drift, deterministic remainder distribution, and real-time custom-split validation.
- **Automatic Balances & Debt Simplification**: Full `Paid / Share / Repaid / Balance` table, diverging balance bar chart, and greedy minimum-transfer *"Who Owes Whom"* cards.
- **Repayments & Transaction History**: One-click pre-filled repayments, unified chronological timeline across expenses & repayments, global search/filters, and **CSV Export**.
- **Dashboard & Visualizations**: Emerald fintech hero balance card, KPI overview, interactive SVG spending-by-category donut chart, responsive desktop sidebar + mobile bottom navigation with floating `+` action button.

## Project Structure

```text
SplitMate/
├── index.html          # Semantic HTML5 shell
├── styles.css          # Complete responsive CSS design system
├── favicon.svg         # Brand icon
├── server.js           # Zero-dependency Node static server
├── package.json        # start, check, test scripts
├── PLAN.md             # Master roadmap & progress ledger
├── js/
│   ├── math.js         # Pure integer-santim financial engine
│   ├── icons.js        # Inline SVG icons, category metadata & esc() helper
│   ├── seed.js         # Pre-seeded proposal demo data
│   ├── store.js        # LocalStorage state store, auth & role rules
│   ├── charts.js       # SVG donut & diverging balance bar charts
│   ├── views.js        # Screen renderers (Auth, Dashboard, Groups, Detail, Settle, Activity, Profile, Admin)
│   ├── modals.js       # Interactive accessible modals
│   └── app.js          # Controller, routing, event delegation & toasts
└── tests/
    └── math.test.mjs   # Built-in node --test unit suite
```

## Optional Firebase Migration Mapping

`js/store.js` isolates all persistence behind clean action functions so local storage can later be swapped to **Firebase Auth + Cloud Firestore**:

- `users/{userId}` — name, shortName, email, phone, role, status, avatarColor, createdAt
- `groups/{groupId}` — name, description, category, inviteCode, creatorId, memberIds, createdAt
- `groups/{groupId}/expenses/{expenseId}` — description, amount, category, payerId, createdBy, date, splitType, participants, shares, notes
- `groups/{groupId}/repayments/{repaymentId}` — fromUserId, toUserId, amount, date, note, recordedBy
