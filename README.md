# Worli Dairy

A milk-subscription system with three roles on one hosted backend:

- **Consumer app** (Android, Expo): subscriptions, skips, vacations, wallet and Razorpay recharges, streaks and rewards.
- **Rider app** (the same APK; the login decides the role): the morning route, with offline-first delivery marking.
- **Admin panel** (web): demand sheet, live delivery status, customers and wallets, riders and routes, offers, settings.

| | Link |
|---|---|
| Android APK | https://expo.dev/artifacts/eas/RyPykJHuom4ZS34hV7KQNLcbTYbPXr23rXXRqisDV4w.apk |
| Admin panel | https://dairy-delivery-platform.vercel.app |
| API (Render) | https://worli-dairy-api-1u9h.onrender.com/health |

## Logins

All accounts are test accounts with dummy data. Payments run in Razorpay **test mode**.

| Role | Account state | Login (phone or email) | Password or OTP |
| :---- | :---- | :---- | :---- |
| Consumer | Active subscription, wallet balance, a running streak, 7 days of history | 9876543210 | OTP `123456` |
| Consumer | New account with no subscription | 9876543211 | OTP `123456` |
| Rider | Has a route assigned for today | 9000000001 (second rider: 9000000002) | OTP `123456` |
| Admin | Full access | admin@worlidairy.test | WorliAdmin@2026 |

- The OTP is a fixed mock: `123456` works for every phone login.
- **Any other 10-digit number creates a brand-new consumer account.** If someone else has already used the "new account" login, use a fresh number to see onboarding and the first-week offer.
- Pay with [Razorpay's test cards](https://razorpay.com/docs/payments/payments/test-card-details/) or the UPI ID `success@razorpay`.

### Tips for reviewers

- **The first request can take about 30 seconds.** The API runs on Render's free plan, which sleeps when idle.
- **Testing the rider app in the daytime:** today's route closes at the 7:00 AM lockout. To try marking stops during the day:
  1. In the admin panel, open **Settings** and set the rider lockout to a later time, for example 11:00 PM. Today's auto-closed stops reopen.
  2. Do the rider testing.
  3. Set the lockout back to 7:00 AM.
- **Skip tomorrow before 8:00 PM IST** to see the stop leave the rider's tomorrow preview and the demand sheet at once. After 8:00 PM, tomorrow is locked and the app offers the day after instead.
- **Nobody rides the demo routes.** Every morning at 7:00 AM, stops nobody marked become "missed delivery window". The customer isn't charged and the streak pauses.

## What's built

**Consumer**
- Phone and OTP login, then onboarding (address on a route, delivery instruction).
- Catalogue of 7 products.
- Subscriptions: daily, alternate days or chosen weekdays, with a start date.
- Changing the plan: skip a day, vacation, quantity change. Every response says when the change applies, for example "This change applies from Fri, 11 Dec" when tonight's 8 PM cutoff has already passed.
- One-day add-ons.
- Wallet: recharge through a Razorpay hosted checkout in a WebView (UPI and card), the offer saving shown before payment, a ledger line for every debit, credit, bonus and reward, and a monthly statement.
- Low-balance warning when the wallet covers fewer than 2 delivery days.
- Delivery calendar.
- Streak on Home, a Streak and rewards screen, milestone celebrations, and a "streak at risk" warning.
- In-app notifications and the count of empty bottles due.

**Rider**
- Today's ordered route: address, items, instruction, bottles to collect.
- Load summary, and a preview of tomorrow.
- Open a stop in Google Maps.
- Mark a stop Delivered or Not delivered (with a reason), with GPS and a timestamp as proof, and bottles collected.
- Works offline: actions queue on the phone and sync without duplicates.
- The 7:00 AM lockout is enforced on the server.
- Dark, high-contrast UI with large buttons.

**Admin**
- **Today:** the on-time delivery rate, per-route progress (polled every 5 s) and a 14-day revenue and not-delivered report.
- **Demand sheet:** live until the cutoff, then locked, with CSV export.
- **Products:** add, edit, price, switch on or off.
- **Customers:** subscriptions, wallet and streak, plus manual wallet credit or debit with a required reason.
- **Riders and routes:** add riders, assign customers, set the stop order.
- **Offers:** create, schedule, switch off, and usage stats.
- **Settings:** cutoff, lockout and late-sync grace time.

## Architecture

```
 Expo app (consumer + rider) ─┐
                              ├──► Express API (Render) ──► Supabase Postgres
 Admin (Vite + React, Vercel)─┘       ▲          ▲
                                      │          └── Razorpay (orders, signature check, webhook)
                     cron-job.org ────┘ POST /internal/tick every 5 min
```

Every request goes through the API, and the API holds every business rule. The apps only display what the server decides.

- **One source of truth.** `computeOrdersForDate()` in `apps/api/src/services/orders.js` decides what each customer gets on a date. The rider's route, the tomorrow preview, the admin demand sheet and the consumer's "next delivery" all call it. A skip before the cutoff therefore disappears from all of them at once.
- **Locking at the cutoff.** At 8:00 PM IST, `ensureLocked()` writes tomorrow's orders into `deliveries` and `delivery_items`, with prices captured at that moment. It inserts into `daily_order_locks … ON CONFLICT DO NOTHING`, so only the first caller does the work. It runs from the cron tick and also on demand before reads. A sleeping server or a missed cron tick never leaves a day unlocked, and a day the server slept through is closed on the next request.
- **Time.** All dates, cutoffs and lockouts are computed in IST with Luxon from the **server** clock. Every domain function takes `now` as an argument, so tests pin the clock. The cutoff and lockout times live in `app_settings`, which the admin edits.
- **Money is never applied twice.** The wallet is an append-only ledger in paise. `postLedger()` locks the customer row and refuses a repeated idempotency key: `charge:<deliveryId>`, `recharge:<razorpayPaymentId>`, `bonus:…`, `reward:…`, `admin:<uuid>`. A unique constraint on that key is the last line of defence.
  - Charging happens only when a stop is marked Delivered.
  - Razorpay credits happen only after the server verifies the signature (checkout callback) or the webhook signature. Both arrive at the same locked `creditPayment()`, so either can come first, or twice.
- **Offline rider sync.** Each tap is stored in SQLite on the phone with a `client_action_id` (a UUID). The phone syncs when the network returns, when the app comes to the foreground, every 30 s and after each tap. The server records each `client_action_id` once and answers a repeat with the stored result. How the server decides whether a late sync counts is in business question 3 below.
- **Offers, streaks and rewards** are calculated on the server only. Per-customer limits are enforced in the same transaction as the payment, with a unique `(offer, customer, usage_number)`. Each milestone is earned once (unique `(customer, milestone)`).

### Repository layout

| Path | What's there |
|---|---|
| `apps/api` | Express API (plain JavaScript, ES modules). `src/domain` holds pure business rules (unit-tested), `src/services` the database work in transactions, `src/routes` the HTTP layer, `scripts/seed.js` the demo data. |
| `apps/mobile` | Expo app (expo-router). Consumer screens in `src/app/(consumer)`, rider screens in `src/app/(rider)`, the offline queue in `src/offline`. |
| `apps/admin` | Vite + React + Mantine admin panel. |
| `supabase/migrations` | The database schema. |
| `render.yaml` | Render blueprint for the API. |

## Assumptions and decisions

- **Charge on Delivered, not at lock time.** A missed or not-delivered stop is never charged, so no refunds are needed. At lock time the server checks the balance against money already promised to earlier locked days.
- **Low balance at the cutoff.** If the wallet can't pay for tomorrow when it locks, that day is skipped. The customer is notified, and it counts as a missed payment for the streak. Home warns before this happens: a low-balance warning below 2 days, and "recharge before 8 PM to keep your N-day streak".
- **Streak rules:**
  - A delivered day adds 1.
  - **A vacation pauses the streak; it doesn't break it.** Pausing deliveries while away is the behaviour we want customers to use instead of cancelling, so it shouldn't cost them their streak. A skip pauses the streak the same way, and so does a day with no delivery on alternate-day or weekday plans.
  - A failed payment (low balance at the cutoff) or a customer-side failure (no one available, gate locked) resets the streak.
  - Our own failures (rider missed the window, address not found) pause the streak; the customer shouldn't lose it for our mistake.
- **Milestones:** 7 days earns ₹20 credit, 30 days ₹45 and 90 days ₹100, each paid once into the wallet. Badges stay earned even if the streak later resets.
- **Offers built:**
  - First week at ₹1: new customers, milk at ₹1 a unit for their first 7 delivery days.
  - ₹100 bonus on a ₹2,000 recharge.
  - ₹300 bonus on a ₹5,000 recharge.

  Offers are scheduled, limited and switched off from the admin panel.
- **Before and after the cutoff.** A change requested after the cutoff for a locked day is refused with the next open day; it never silently moves. The app asks "Skip Fri, 11 Dec instead?".
- **Admin changes:**
  - A price change applies to days not yet locked; locked days keep their price.
  - Giving a route to another rider moves today's open stops to that rider.
  - A later lockout reopens stops that were auto-closed as missed, but never ones a rider marked.
- **Proof of delivery** is GPS plus a server timestamp. A photo is optional in the brief and was cut.
- **Authentication:** the OTP is mocked as `123456`. One account per phone number. The admin signs in with email and password. Sessions are 30-day JWTs.
- **One dairy hub and two Bengaluru routes.** New customers are placed on a route by area.

## Running it locally

Needs Node 22 and a Postgres database: a free Supabase project, or local Postgres.

```bash
# 1. Database: run supabase/migrations/20261207000000_init_schema.sql in the Supabase SQL editor.
#    (For plain local Postgres, see how tests/integration/helpers.js stubs Supabase's storage schema.)

# 2. API
cd apps/api
npm install
cp .env.example .env            # fill in DATABASE_URL, JWT_SECRET and TICK_SECRET; Razorpay test keys for payments
npm run seed -- --reset         # wipes and rebuilds the demo data, with dates relative to today (IST)
npm run dev                     # http://localhost:4000/health

# 3. Admin panel
cd ../admin
npm install
VITE_API_URL=http://localhost:4000 npm run dev    # http://localhost:5173

# 4. Mobile app (Expo Go on an Android phone)
cd ../mobile
npm install
EXPO_PUBLIC_API_URL=https://worli-dairy-api-1u9h.onrender.com npx expo start --tunnel
```

**Building the APK:** `cd apps/mobile && eas build -p android --profile preview` (see `eas.json`).

### Tests

```bash
cd apps/api
npm test        # unit tests: cutoff and effective dates, lockout and late sync, wallet, pricing, offers, streaks
TEST_DATABASE_URL=postgres://postgres@localhost:5432/worli_test npm test   # adds integration tests (wipes that DB)
```

There are 176 tests in total. The integration tests run the real services against Postgres and cover:
- a delivery marked twice;
- the same offline batch synced twice;
- a Razorpay verify call and webhook arriving twice;
- a phone clock wound back;
- a skip at 7:59 PM versus 8:05 PM;
- admin changes that move routes and cutoffs.

## Where AI was used

I built this with Claude Code (Anthropic's coding assistant) as a pair programmer, throughout:
- turning the brief into a plan and a database schema;
- writing the API, the mobile and admin screens, and the tests;
- debugging, for example Expo Go connection issues and Postgres returning a `numeric` sum as a string;
- drafting this README.

I made the product decisions myself and reviewed every change:
- charging on Delivered;
- the streak and vacation rules;
- low balance at the cutoff skipping the day;
- the monotonic-clock lockout check.

The tests pin each rule I chose.

## Business questions

### 1. A customer taps "skip tomorrow" at 8:05 PM, 5 minutes after cutoff. What should the app do, and why?

Refuse it clearly and offer the next open day; never skip a different day silently. At 8:00 PM the server locks tomorrow's orders. The dairy has ordered milk from farmers and packed each route from that number, and the rider's van is loaded from it. Accepting a late skip would either waste a packed bottle or make the sheet disagree with the van. The server returns "Orders for Thu, 10 Dec locked at 8:00 PM the night before", together with the next open date. The app then asks "Skip Fri, 11 Dec instead?", and one tap does it. The check runs on the server's IST clock, so a phone in another time zone, or with its clock changed, can't get round it. Tomorrow's milk still arrives, and it's charged only when it's delivered.

### 2. A rider marks a stop Not delivered. What should happen to the customer's wallet, the unsold milk, and the customer's notifications?

**Wallet:** nothing is deducted. Charges happen only on Delivered, so the money set aside for that day simply becomes available again; no refund is needed. **Notification:** the customer is told straight away: "We could not deliver because the gate was locked. You have not been charged." Customer-side reasons (unavailable, gate locked) reset the streak. Our side's reasons (address not found, missed window) only pause it. **Milk:** it goes back to the hub on the van. Today the admin sees not-delivered counts per route and day; what I'd add is a return count at the end of the shift. Returned milk can be sold that morning to walk-in or shop customers, or turned into curd or paneer. A customer who fails repeatedly should be flagged for a call, to fix the gate access or the delivery instruction.

### 3. A rider marks a stop Delivered while offline at 6:55 AM, and the phone syncs at 7:20 AM, after the lockout. How does your system decide whether to accept it, without trusting the phone's clock blindly?

The server trusts its own clock, plus one measurement the phone can't fake by changing its clock. At the tap, the app records `performance.now()`, a monotonic clock that ignores changes to the phone's time setting. At sync it sends the milliseconds elapsed since the tap. The server computes its receive time (7:20) minus 25 minutes = 6:55, before the lockout. The sync also arrived within the 120-minute grace window, so it's accepted: the stop, auto-closed as missed at 7:00, becomes Delivered and is charged exactly once. If the app restarted in between, the monotonic reading isn't comparable. The server then corrects the tap time by the phone clock's error at sync time; a clock wound back is wrong by the same amount at both moments. With no usable evidence, it uses its own time, and the action is rejected.

### 4. Beyond adding up subscriptions, how would you estimate tomorrow's demand more accurately? Think about new sign-ups, vacations and festivals.

The sheet already subtracts skips and booked vacations and adds one-day add-ons, live until 8 PM. To do better:
- **Late changes:** if farmers are ordered from before the cutoff, forecast the skips still to come, using last-hour skip rates by weekday and area.
- **New sign-ups:** count subscriptions already starting tomorrow, plus onboarded-but-not-subscribed customers multiplied by their historical conversion rate.
- **Vacations:** booked ones are already known. School holidays and long weekends predict more, so use last year's rate for the same week.
- **Festivals:** Diwali, Ganesh Chaturthi and Pongal raise ghee, paneer and curd demand and lower plain milk in some homes. Use last year's lift for the same festival per product, and let customers pre-book festive add-ons a week ahead.
- **Losses:** keep a small per-route buffer sized to that route's recent not-delivered and breakage rate.

### 5. Milk spoils within hours. Which feature in your app does most to reduce wastage?

The 8 PM lock and the demand sheet it produces. Procurement and packing use a number that can't change afterwards, and it is computed by the same function that builds the riders' routes. Everything packed has a stop waiting for it. Two details make that number more accurate:
- **Skip before the cutoff, not on the doorstep.** Skips and vacations are easy in the app until 8 PM, so changes arrive before milk is ordered.
- **No packing for someone who can't pay.** A customer whose balance can't cover tomorrow is left out at lock time, after a warning on Home beforehand. Their bottle is never packed, rather than coming back on the van.

### 6. Which single metric would you put at the top of the admin home screen, and why?

The on-time delivery rate for today: stops delivered before the 7:00 AM lockout, divided by stops due. It's the top number on the admin's Today page. For a daily-milk subscription, the morning delivery is the whole product. A missed breakfast is what makes a customer cancel, and it's the one failure they notice every time. This single number moves with everything operational: rider performance, bad addresses, gate access and late loading. Revenue follows from it. It is actionable in real time, too. At 6:15 AM the admin can see one route at 40% and call that rider. Revenue or active subscriptions only tell you about a problem a week later.

### 7. Which offer or game mechanic in your app will do most to keep customers subscribed, and how do you stop people abusing it, for example by creating many new accounts?

The delivery streak with milestone credits (₹20 at 7 days, ₹45 at 30, ₹100 at 90), plus the "recharge before 8 PM to keep your 12-day streak" warning. It rewards what the business needs: an unbroken, prepaid subscription. Vacations pause it, so customers pause instead of cancelling.

It's hard to abuse:
- Rewards need consecutive days of milk delivered and paid for at full price. A fake account must buy a week of milk to earn ₹20.
- Each milestone pays once per customer (unique constraint plus ledger idempotency key), computed only on the server.

The first-week ₹1 offer is the real target. It's limited to phone-verified accounts (OTP, mocked here) with no paid delivery, once per customer, and only on days actually delivered. Next: one per address and device, capped at 1 L a day.

### 8. What did you cut, and what would you build next with one more week?

**Cut, on purpose:**
- complaints with a photo and refund-to-wallet;
- photo proof of delivery (GPS and timestamp are kept);
- push notifications (there is an in-app feed);
- rider stop reordering;
- cash on delivery;
- referrals, levels and scratch cards;
- the prepaid-plan free-days offer;
- a statement PDF;
- an iOS build;
- real SMS OTP.

**Next week, in order:**
1. Push notifications: "delivered", and a 6 PM "your balance won't cover tomorrow".
2. Complaints with a photo, plus an admin queue with refund-to-wallet.
3. Returned-stock logging at the end of the shift, feeding a simple demand forecast.
4. Photo proof, uploaded through signed Supabase Storage URLs.
5. A referral credit to both customers after the friend's first paid delivery.
6. Real OTP, admin roles and an audit log.
