# Implementation plan: Worli Dairy take-home (Consumer + Rider app, Admin web, Node API)

## Context
This is the 5-day take-home in `Mobile Engineer Take-Home_ Worli Dairy App.md`: a hosted milk-subscription system with three roles on one backend.

**Already done:**
- The Supabase schema of 23 tables, RLS, 2 private buckets and the settings row. It is in `supabase/migrations/20261207000000_init_schema.sql`, tested locally and applied with the Chrome-extension prompt in `docs/supabase-setup-prompt.md`.

**Decided by the user:**
- Mobile: React Native with Expo.
- Backend: Node with **JavaScript + Express**.
- Database: Supabase.
- Razorpay: checkout on a **hosted page shown in a WebView**.

**Decided earlier:**
- All traffic goes through Node, and Node holds every business rule.

**The goal:** a working core that wins on the things the brief grades hardest:
1. One source of truth: a skip reaches the rider's route and the demand sheet.
2. The IST cutoff and lockout, enforced on the server.
3. Wallet, payment and sync operations that never apply twice.
4. Rider offline sync.
5. Offers, streaks and rewards calculated on the server.

The user changes this code live in the next round, so the code favours being plain over being clever.

## How we'll work (confirmed by the user)
- **Phase by phase with review.** I build one phase, run its tests, commit, and stop. I then summarise what was built and how it works, and the user reviews and runs it before the next phase starts.
- **Accounts are created only when a phase needs them.** None exist yet. I'll say exactly what to create, and which keys go in `.env`, at that point:
  - Render: the end of Phase 1, for the API deploy. Until then everything runs locally against Supabase.
  - Razorpay test-mode keys and a webhook secret: Phase 2, for recharges.
  - Vercel: Phase 4, for the admin panel.
  - Expo (EAS): Phase 5, for the APK.
  - cron-job.org: right after the Render deploy.
  - I also need the Supabase project's pooler connection string, the service-role key and the project URL. The user puts these in `apps/api/.env`, which is git-ignored.

## Confirmed decisions
- **Language:** JavaScript everywhere (API, Expo app, admin). *(confirmed)*
- **Low balance at lock time:** skip the day, notify the customer, and break the streak. *(confirmed)*

## My calls (change any before approving)
- **One Expo app for consumer and rider.** Login sends the user to the consumer or rider screens based on their role, so there is one APK to submit.
- **Admin is a separate web app:** Vite + React + Mantine, hosted on Vercel.
- **Hosting:** API on Render's free tier. A cron-job.org job calls `POST /internal/tick` every 5 minutes. That keeps Render awake, stops Supabase pausing for inactivity, and runs the cutoff and lockout jobs.
- **Database access:** `pg` with raw SQL over the Supabase pooler connection string, because wallet changes need real transactions. `@supabase/supabase-js` is used only for Storage signed URLs.
- **Time:** Luxon, always in `Asia/Kolkata`. Every domain function takes `now` as a parameter so tests can control the clock.
- **Mock OTP** `123456` for consumers and riders. The admin logs in with email and a bcrypt password. Sessions are JWTs with a 30-day expiry.
- **Charge on Delivered, not at lock time.** Missed deliveries are therefore never charged.
- **Streak rules:**
  - The streak counts delivered days.
  - Vacation, a skip, or a non-delivery day (for example on alternate-day plans) **freezes** it.
  - It breaks on `insufficient_balance`, `customer_unavailable` or `gate_locked`.
  - It stays frozen (not broken) on rider-side failures: `missed_delivery_window` and `address_not_found`.
- **Offers built:**
  - `intro_price`: the first 7 delivery days of milk at ₹1 per unit, for new subscribers.
  - `recharge_bonus`: ₹100 bonus on a recharge of ₹2,000 or more.
  - `prepaid_free_days`: allowed by the schema, but not built.
- **Milestones:** at 7 delivered days a badge plus ₹20 credit, at 30 a free curd add-on, at 90 ₹100 credit.
- **Scope cuts (to list in the README):** referrals, levels, scratch cards, leaderboard, rider reordering of stops, monthly statement PDF, prepaid plans. The proof photo is optional; GPS plus timestamp is the required proof.
- **Built only if there's time:** complaints with photo, reports, push notifications. An in-app notification feed is built regardless.

## Repo layout (plain folders, no shared package, so there's no Metro monorepo risk)
```
apps/api/       Express API (JS, ESM), Vitest tests, seed script
apps/mobile/    Expo app (expo-router), consumer and rider screens
apps/admin/     Vite + React + Mantine admin panel
supabase/migrations/   (exists)
docs/                   (exists) + README assets
README.md
```

## Backend design (`apps/api/src`)
- `config.js`: environment variables checked with zod: `DATABASE_URL`, `JWT_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TICK_SECRET`, `ADMIN_ORIGIN`.
- `db.js`: a `pg` Pool, `query()`, and a `withTx(fn)` helper (BEGIN, then COMMIT or ROLLBACK).

### `domain/`: pure functions, no database. These are what the brief's required unit tests cover.
- `time.js`: `istNow(now)`, `istDate(now)`, `addDays`, `cutoffInstantFor(deliveryDate, settings)` (8 PM IST on the day before), `lockoutInstantFor(date, settings)`, and `firstEditableDate(now, settings)` (tomorrow if before cutoff, otherwise the day after). The response message is built here too, e.g. "Applies from Wed 10 Dec because today's 8 PM cutoff has passed."
- `schedule.js`: `deliversOn(subscription, date)` handles daily, alternate days (counted from the start date) and ISO weekdays, along with the start and end dates. `quantityOn(subscription, changes, date)` returns the latest effective quantity change, or the base quantity.
- `pricing.js`: `buildOrderLines({subscriptions, changes, addons, products, offerState, date})` returns lines with unit price, discount and line total, plus totals. The intro-price discount is applied here.
- `offers.js`:
  - `isOfferEligible(offer, customerCtx, now)`: active, inside the date window, eligibility, under the per-customer and total limits.
  - `rechargeBonus(offers, amount, ctx, now)`: the best bonus that applies.
  - `introOfferState(...)`: how many intro days are used and how many remain.
- `streak.js`: `computeStreak(history)` applies the freeze and break rules above. `milestonesReached(streak, milestones, alreadyEarned)`.
- `lockout.js`: `resolveActionTime({serverReceivedAt, clientElapsedMs, clientRecordedAt, clockOffsetMs})` and `canMarkDelivered({actionTime, receivedAt, lockoutAt, graceMinutes})`.
  - **Primary source:** the server's receive time minus the elapsed time from the phone's monotonic clock (`performance.now()` differences). Changing the phone's clock doesn't affect this.
  - **Fallback:** the device time corrected by the server clock offset recorded at the last sync.
  - **Rule:** accept if the action happened before the lockout and the sync arrives within `late_sync_grace_minutes` (default 120). Otherwise reject.

### `services/`: database work, transactional where it matters
- **`orders.js`**
  - `computeOrdersForDate(client, date)`: the single source of truth. It loads active customers on routes, their subscriptions, quantity changes, skips, vacations, add-ons, products and offer state, and returns the stops with their lines. Skipped or paused customers come back marked `skipped`.
  - `ensureLocked(date)`: inside one transaction it runs `insert into daily_order_locks ... on conflict do nothing returning`, so only the first caller materializes. It then writes `deliveries` and `delivery_items` from `computeOrdersForDate`, with prices captured at that moment and the balance check.
  - It is called lazily on any read for a date whose cutoff has passed, and also by tick.
  - **Before the cutoff**, the demand sheet, the rider's "tomorrow" preview and the consumer's "next delivery" all call `computeOrdersForDate` live. That's why a skip drops off everywhere at once.
- **`wallet.js`**: `postLedger(client, {customerId, type, amountPaise, idempotencyKey, ...})`:
  1. `SELECT ... FOR UPDATE` on the customer row.
  2. If the idempotency key already exists, return the existing entry and do nothing.
  3. Otherwise insert the entry with `balance_after_paise` and update the cached balance.
  - The unique constraint on the key is the last line of defence.
  - Key formats: `charge:<deliveryId>`, `recharge:<rzpPaymentId>`, `bonus:<rzpPaymentId>`, `reward:<customerId>:<milestoneId>`, `admin:<uuid>`, `refund:<complaintId>`.
- **`deliveries.js`**
  - `applyRiderAction(action)` (in a transaction):
    1. Insert into `rider_sync_actions`. If a row for that `client_action_id` already exists, return the stored result. This is the duplicate-sync guard.
    2. Lock the delivery row and validate the stop's status changes.
    3. For Delivered: check timing with `canMarkDelivered`, then `postLedger(charge:<id>)`, decrease `empty_bottles_due`, update the streak and milestones, and create a notification.
    4. For Not delivered: require a reason, don't charge, and notify the customer.
    5. Overriding an auto `missed_delivery_window` with an earlier, credible Delivered is allowed within the grace window.
  - `finalizeLockout(date)`: once the server time is past the lockout, every `pending` stop becomes `not_delivered` with the reason `missed_delivery_window`. It runs lazily on reads and from tick.
- **`payments.js`**
  - `createOrder(customerId, amount)`: calls the Razorpay Orders API and inserts a `payments` row.
  - `verifyAndCredit({orderId, paymentId, signature} | webhook)`:
    1. HMAC-SHA256 check with the key secret, or with the webhook secret for webhooks.
    2. In a transaction: lock the payment row; if it's already `paid`, do nothing.
    3. Otherwise `postLedger(recharge:…)`, apply the recharge bonus through `offers` with an `offer_redemptions` usage number, and record `postLedger(bonus:…)`.
  - The checkout callback and the webhook share this path, so either can arrive first, or twice.
- **`streaks.js`**: recompute from delivery history, then award milestones with `insert into customer_milestones ... on conflict do nothing returning`. A reward is posted only if a row was actually inserted.
- **`notifications.js`**: inserts in-app rows. Expo push is added only if there's time.

### `routes/` (with `middleware/auth.js` for the JWT role guard, and an error handler)
- **Auth**
  - `POST /auth/otp/request`
  - `POST /auth/otp/verify`: creates a consumer for a new phone number and returns `isNew` so the app shows onboarding.
  - `POST /auth/admin/login`
- **Consumer**
  - `GET /me/home`: streak, badges, next delivery, wallet, low-balance warning (balance below 2 days of average daily cost), cutoff countdown.
  - `PUT /me/profile`: address and delivery instruction.
  - `GET /products`
  - `GET|POST|PATCH|DELETE /me/subscriptions`: every change response includes `effectiveFrom` and a message.
  - `POST|DELETE /me/skips`, `POST|DELETE /me/vacations`, `POST /me/addons`
  - `GET /me/calendar?month=`
  - `GET /me/wallet`: balance plus the ledger with offer lines.
  - `POST /me/wallet/quote`: bonus preview shown before payment.
  - `GET /me/offers`, `GET /me/notifications`
- **Payments**
  - `POST /payments/orders`: returns `{paymentId, checkoutUrl}`.
  - `GET /pay/:paymentId`: an HTML page that loads `checkout.js` with the public key id only.
  - `POST /payments/verify`
  - `POST /webhooks/razorpay`: uses the raw request body for the signature check.
- **Rider**
  - `GET /rider/route?day=today|tomorrow`: ordered stops (address, lat/lng, items, instruction), the load summary, `serverNow` and `lockoutAt`.
  - `POST /rider/sync {actions[]}`: returns a result for each action.
  - `POST /rider/proof-upload-url`: optional photo upload.
- **Admin**
  - Products: CRUD and the active toggle.
  - `GET /admin/customers` (subscriptions and balance) and `POST /admin/customers/:id/wallet-adjust`, where a reason is required.
  - `GET /admin/demand?date=`, which says whether the sheet is live or locked, and `/admin/demand.csv`.
  - Riders and routes: CRUD, and `PUT /admin/routes/:id/stops` to assign customers and their order.
  - `GET /admin/status/today`, which the admin panel polls every 5 seconds.
  - `GET|PUT /admin/settings`
  - Offers: CRUD, schedule and switch off, plus `GET /admin/offers/stats` (customers who used each offer and total discount).
- **Internal:** `POST /internal/tick`, protected by the `X-Tick-Secret` header. It runs `ensureLocked(tomorrow)` once the cutoff has passed and `finalizeLockout(today)` once the lockout has passed.

### Seed (`apps/api/scripts/seed.js`, rerunnable: truncates first)
- **Catalogue:** 6 products (cow milk 500 ml ₹30 and 1 L ₹60, buffalo milk 500 ml, curd 400 g, paneer 200 g, ghee 500 ml).
- **People:** 1 admin, 2 riders, 2 routes, and 20 customers in Bengaluru with lat/lng, 10 per route.
- **History:** varied subscriptions and 7 days of history built through the real services: locking orders, delivering most stops, a few skips and not-delivered stops, and the charges. Ledgers and streaks therefore come out consistent.
- **Offers and milestones:** the 2 offers, and the milestones.
- **Demo accounts:**
  - Consumer A: running streak with a 7-day badge, healthy balance, history.
  - Consumer B: brand-new, with no subscription.
  - A rider with today's route locked.
- **Lasting for review:** wallets are seeded large enough that daily lazy locking keeps creating routes for the 14-day review window, so the system keeps itself going.

## Mobile design (`apps/mobile`, Expo SDK latest, expo-router, JS)
- **Libraries:**
  - Data and state: `@tanstack/react-query` (with persistence), `zustand`, `expo-secure-store` for the token.
  - Device: `expo-sqlite` for the offline queue, `@react-native-community/netinfo`, `expo-location`, `expo-image-picker`, `expo-crypto` (`randomUUID`).
  - UI: `react-native-webview`, `react-native-calendars`.
- **Auth:** `app/(auth)/login`, `otp`, `onboarding` (name, address, instruction).
- **Consumer tabs:**
  - Home: streak, badges, next delivery card, low-balance banner, cutoff countdown.
  - Subscriptions: create and edit; skip tomorrow, vacation, quantity change, each showing the server's `effectiveFrom` message; add-on.
  - Calendar: delivered, skipped or not delivered.
  - Wallet: balance, ledger, recharge. Recharge shows the offer saving first, then opens the WebView checkout. Success is detected through `postMessage` and the URL, then the app refetches the wallet.
  - Profile: address, instructions, notifications.
- **Rider screens:**
  - `route`: Today / Tomorrow-preview tabs, large high-contrast dark UI, an offline banner with the pending count.
  - `load-summary`
  - `stop/[id]`: "Navigate" opens `geo:` or Google Maps; large Delivered / Not delivered buttons; a reason sheet; bottles collected.
- **Offline (`src/offline/`)**
  - `queue.js`: actions are stored in SQLite as `{client_action_id, delivery_id, type, payload, client_recorded_at, mono_at_action}`.
  - The UI updates optimistically from the queue merged over the cached route.
  - `sync.js` runs when the network returns, when the app comes to the foreground, and every 30 seconds. It sends batches in order, each with `client_elapsed_ms = performance.now() - mono_at_action`, and removes an action once the server returns a result for it (applied or rejected). Rejected actions show up as an alert on that stop.
  - The clock offset is stored on every successful route fetch.
- **APK:** `eas build -p android --profile preview` produces the APK link. The API URL is set with `EXPO_PUBLIC_API_URL`.

## Admin design (`apps/admin`, Vite + React + Mantine + React Query + react-router, JS)
- **Pages:**
  - Login
  - Dashboard: today's status per route, polled every 5 seconds, with the top metric being today's on-time delivery rate.
  - Demand: live or locked, with CSV export.
  - Products
  - Customers: wallet adjust modal.
  - Riders & routes: assign customers and set their order.
  - Offers: form and stats.
  - Settings: cutoff and lockout times.
- **Hosting:** deploys to Vercel with `VITE_API_URL`.

## Build order (one commit per feature, which gives a real history; a review stop after each phase)
1. **API foundation.** Scaffold `apps/api`, write `domain/*` with **unit tests first**, then `db.js`, auth, and the orders, wallet and deliveries services. Add integration tests on a local Postgres (Homebrew `postgresql@17`) for: a double delivery charge, a duplicate sync, and a duplicate verify plus webhook. Then the seed script, deploying to Render, and setting up the cron tick.
2. **Consumer app.** Login, onboarding, catalogue, subscriptions with effective-date messages, skip, vacation, add-on, calendar, wallet, Razorpay WebView, and the offer previews.
3. **Rider app.** Route, load summary, maps, mark actions, offline queue and sync, lockout handling, and the tomorrow preview.
4. **Admin panel.** All the must-have pages plus offers and stats.
5. **Gamification polish.** Streak on home, badges, milestone rewards, notifications feed. Then the first EAS APK build. Build early, because the free build queue can be slow.
6. **Ship.** Final seed, README (setup, architecture, assumptions, AI usage, the 8 business answers in 150 words or fewer each, the scope cuts, the logins table), and the screen recording script.

## Verification
- `npm test` in `apps/api`:
  - Unit tests for cutoff and effective date (19:59 vs 20:01 IST, and a device in another timezone).
  - Lockout: 06:59 accepted, 07:01 rejected, a late sync within and beyond the grace window, and a phone clock that's been tampered with.
  - Pricing and intro offer, recharge bonus and limits, streak freeze and break.
  - Integration tests for each idempotency case.
- After deploying, run a curl smoke script: OTP login, skip tomorrow, then confirm the stop is gone from `/rider/route?day=tomorrow` and from `/admin/demand`.
- Razorpay test mode end to end: card `4111 1111 1111 1111` and UPI `success@razorpay`. Replaying the verify call or the webhook must not change the balance.
- Rider offline: airplane mode, mark 3 stops, reconnect. Each is applied exactly once. Sending the same batch again returns the stored results.
- Install the APK on a real Android device and run the full demo flow for the screen recording.
