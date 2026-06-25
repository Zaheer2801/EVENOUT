# EvenOut

Receipt-first expense splitting for groups. Upload a photo of a receipt, extract line items via OCR, and split the bill instantly — without a tedious per-item wizard.

---

## Why these technology choices

| Concern | Choice | Reason |
|---|---|---|
| Full-stack framework | **Next.js 14 (App Router)** | SSR + API routes in one deploy; excellent image/file handling |
| API layer | **tRPC v10** | End-to-end type safety; no REST schema drift |
| Database | **Prisma + SQLite** (dev) / **PostgreSQL** (prod) | SQLite needs zero setup for local dev; schema is identical for both |
| Auth | **NextAuth.js v4** | Supports email/password + Google OAuth; Prisma adapter keeps sessions in DB |
| Financial math | **dinero.js v2** | Prevents floating-point cent bugs; `allocate()` guarantees splits sum exactly to total |
| OCR | **Google Cloud Vision** (`DOCUMENT_TEXT_DETECTION`) | Best accuracy for crumpled/thermal receipts; REST API (no native modules) |
| UI | **Tailwind CSS v3 + Radix UI primitives** | Accessible, composable; dark mode out of the box |
| Charts | **Recharts** | Lightweight, composable, SSR-compatible |
| Push notifications | **Firebase Admin SDK (FCM)** | Reliable delivery; works across Android/iOS/Web |
| Email | **Nodemailer + Gmail OAuth2** | Reserved for settle-up and weekly digest only |
| WhatsApp | **Meta Cloud API (template messages)** | Settle-up only; cost-controlled via pre-approved templates |
| Testing | **Vitest + fast-check** | Property-based tests guarantee split math across randomized inputs |

---

## Quick start

### 1. Install dependencies

```bash
cd EvenOut
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` — the minimum required for local dev:

```env
DATABASE_URL="file:./dev.db"
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="run: openssl rand -base64 32"
```

Everything else (OCR, notifications) is optional — the app degrades gracefully when credentials are missing.

### 3. Set up the database

```bash
npm run db:push     # push schema to dev.db
npm run db:seed     # seed categories + demo user
```

This creates:
- All 24 built-in categories (groceries/dairy/vegetables/meat/…)
- Demo user: `demo@evenout.app` / `password123`
- A sample "Apartment" group with a rent recurring expense

### 4. Run locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Run tests

```bash
npm test
```

The test suite includes property-based tests (fast-check) that verify:
- `splitEvenly` always sums to the original total
- `allocateWithRatios` always sums to the original total
- `computeReceiptSplit` (with prorated tax/tip) always sums to grandTotal
- `computeRecurringSplit` always sums to the charge amount
- Debt simplification produces correct net settlements with minimum transfers

These are **release gates** — they must pass before deploying.

---

## Architecture overview

```
EvenOut/
├── src/
│   ├── app/
│   │   ├── (auth)/              # Login, Register
│   │   ├── (dashboard)/         # Protected pages (middleware enforced)
│   │   │   ├── dashboard/       # Overview + balance summary
│   │   │   ├── groups/
│   │   │   │   ├── new/         # Create group
│   │   │   │   └── [groupId]/
│   │   │   │       ├── page.tsx         # Group overview + recent activity
│   │   │   │       ├── receipts/new/    # Upload + OCR trigger
│   │   │   │       ├── receipts/manual/ # Manual entry (OCR bypass)
│   │   │   │       ├── receipts/[id]/review/  # OCR review + edit
│   │   │   │       ├── receipts/[id]/assign/  # Quick/Grid/Wizard split
│   │   │   │       ├── ledger/          # Running balance, settle up
│   │   │   │       ├── insights/        # Category charts + trends
│   │   │   │       ├── recurring/       # Recurring expenses
│   │   │   │       └── invite/          # Invite member by email
│   │   │   └── settings/        # Profile + assignment rules
│   │   └── api/
│   │       ├── auth/[...nextauth]/  # NextAuth handler
│   │       ├── trpc/[trpc]/         # tRPC HTTP endpoint
│   │       ├── upload/              # File upload + OCR trigger
│   │       └── cron/recurring/      # Scheduled charge generation
│   ├── server/
│   │   ├── trpc.ts              # tRPC init + middleware (auth, group membership)
│   │   ├── context.ts           # Request context (session + prisma)
│   │   └── routers/
│   │       ├── groups.ts        # CRUD + invite/join
│   │       ├── receipts.ts      # Upload, OCR save, assign, confirm
│   │       ├── ledger.ts        # Balances, simplified debts, settle
│   │       ├── recurring.ts     # Recurring expenses + charge generation
│   │       ├── insights.ts      # Spend analytics + dashboard summary
│   │       ├── rules.ts         # Persistent assignment rules
│   │       └── notifications.ts # In-app + FCM token registration
│   └── lib/
│       ├── money.ts             # dinero.js splits + proration (no raw floats)
│       ├── ocr.ts               # Google Vision REST API call
│       ├── receipt-parser.ts    # Rule-based text → structured receipt
│       ├── debt-simplification.ts # Net balance + greedy minimization
│       ├── assignment-rules.ts  # Persistent rule matching engine
│       ├── categories.ts        # Category tree + auto-categorization
│       ├── recurring.ts         # Due-date computation + proration
│       └── notifications/       # FCM / Gmail / WhatsApp (pluggable)
├── prisma/
│   ├── schema.prisma            # Full data model
│   └── seed.ts                  # Categories + demo data
└── tests/
    ├── money.property.test.ts   # fast-check: split math invariants
    ├── debt-simplification.test.ts
    └── receipt-parser.test.ts
```

---

## Required environment variables

### Minimum (local dev)

| Variable | Description |
|---|---|
| `DATABASE_URL` | `file:./dev.db` for SQLite, or a PostgreSQL connection string |
| `NEXTAUTH_URL` | Full URL of your app (e.g. `http://localhost:3000`) |
| `NEXTAUTH_SECRET` | Random 32-byte base64 string (`openssl rand -base64 32`) |

### OCR — Google Cloud Vision (optional but recommended)

The app works without OCR — users can always enter receipts manually. When OCR is unavailable, the upload screen says so clearly and offers manual entry as the primary path.

**Option A — API key** (easiest):
1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a project → enable **Cloud Vision API**
3. Credentials → API key → restrict to Cloud Vision
4. Set `GOOGLE_VISION_API_KEY=<your key>`

**Option B — Service account**:
1. Create a service account with the `roles/cloudvision.user` role
2. Download the JSON key
3. Set `GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json`

### Firebase (push notifications)

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com)
2. Project settings → Service accounts → Generate new private key
3. Set `FIREBASE_SERVICE_ACCOUNT_JSON=<paste JSON as single line>`

Or set the individual fields: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.

If not configured, the app logs a warning on first notification attempt and continues without push delivery.

### Gmail API (settle-up emails)

Only used for settle-up confirmations and weekly digests — not every event.

1. Enable the Gmail API in your Google Cloud project
2. Create OAuth2 credentials (Web application or Desktop app)
3. Run the OAuth2 flow once to get a refresh token (see [Gmail OAuth2 guide](https://developers.google.com/gmail/api/quickstart/nodejs))
4. Set:
   ```env
   GMAIL_CLIENT_ID=...
   GMAIL_CLIENT_SECRET=...
   GMAIL_REFRESH_TOKEN=...
   GMAIL_USER=your@gmail.com
   ```

**Note on quotas**: Gmail API allows 1 billion quota units/day. A `users.messages.send` costs 100 units. At 10M sends/day you'd hit the limit — well beyond any reasonable single-app usage. Still, only send for the reserved events above, not every action.

### WhatsApp Cloud API (settle-up only)

1. Create a Meta developer account at [developers.facebook.com](https://developers.facebook.com)
2. Create an App → Add WhatsApp product
3. Get a test phone number or register your own
4. Create and submit the message template `settle_up_request` for approval
5. Set:
   ```env
   WHATSAPP_PHONE_NUMBER_ID=...
   WHATSAPP_ACCESS_TOKEN=...
   ```

WhatsApp Business messages are billed per conversation (not per message). Only initiate for critical actions (settle-up) to control cost.

### Recurring charge cron

The `/api/cron/recurring` endpoint generates charges for all due recurring expenses. Call it daily via:

- **Vercel Cron**: add to `vercel.json`
- **GitHub Actions**: schedule workflow to POST to the endpoint
- **cron-job.org**: free external cron service

Set `CRON_SECRET` and send it as `x-cron-secret` header to authenticate.

---

## Production: switching to PostgreSQL

1. Provision a PostgreSQL database (Neon, Supabase, PlanetScale, Railway, etc.)
2. Update `prisma/schema.prisma`:
   ```prisma
   datasource db {
     provider = "postgresql"
     url      = env("DATABASE_URL")
   }
   ```
3. Set `DATABASE_URL` to your PostgreSQL connection string
4. Run `npx prisma migrate dev --name init`

---

## Financial correctness guarantees

- All amounts are stored and computed as **integer cents** (no floating-point money)
- `dinero.js`'s `allocate()` uses the **largest remainder method** — guaranteed to sum exactly to the original total with no lost or invented cents
- Tax and tip are **prorated proportionally** to each person's item subtotal (not split evenly)
- Debt simplification uses a greedy balance algorithm that produces the **minimum number of transfers**
- Property-based tests (`npm test`) validate all of the above across thousands of randomized inputs

---

## Feature summary

| Feature | Status |
|---|---|
| Email/password auth | ✅ |
| Google OAuth | ✅ (if credentials set) |
| Multi-group support | ✅ |
| Email invitations | ✅ |
| Receipt upload (JPEG/PNG/PDF) | ✅ |
| Google Cloud Vision OCR | ✅ |
| Manual receipt entry | ✅ (primary path when OCR unavailable) |
| OCR review with confidence indicators | ✅ |
| Quick Split (1-tap even split) | ✅ |
| Tap-to-assign grid | ✅ |
| Item-by-item wizard | ✅ |
| Persistent assignment rules | ✅ |
| Tax/tip proration (not even split) | ✅ |
| Auto-categorization | ✅ |
| Recurring expenses (weekly/monthly/yearly) | ✅ |
| Recurring charge cron endpoint | ✅ |
| Prorated recurring charges | ✅ |
| Ledger + running balances | ✅ |
| Debt simplification | ✅ |
| Settle up (record only) | ✅ |
| Category spend insights + charts | ✅ |
| Monthly trend charts | ✅ |
| In-app notifications | ✅ |
| FCM push notifications | ✅ (if credentials set) |
| Gmail settle-up emails | ✅ (if credentials set) |
| WhatsApp settle-up | ✅ (if credentials set) |
| Dark mode | ✅ |
| Responsive (mobile + desktop) | ✅ |
| Property-based financial tests | ✅ |
