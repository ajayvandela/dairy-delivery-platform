# Worli Dairy API

Node.js + Express (plain JavaScript, ES modules) on Supabase Postgres. One backend for the consumer app, the rider app and the admin panel.

## Run locally

```bash
cd apps/api
npm install
cp .env.example .env        # fill in DATABASE_URL and JWT_SECRET
npm run seed -- --reset     # wipes and re-creates the demo data (dates relative to today, IST)
npm run dev                 # http://localhost:4000/health
```

## Tests

```bash
npm test                    # unit tests (business rules: cutoff, lockout, wallet, offers, streaks)

# Integration tests also need a throwaway Postgres database (it gets wiped):
TEST_DATABASE_URL=postgres://postgres@localhost:5432/worli_test npm test
```

## Layout

| Folder | What lives there |
|---|---|
| `src/domain/` | Pure business rules, no database: IST time and cutoff, schedules, pricing, offers, streaks, lockout timing, wallet rules. Unit-tested. |
| `src/services/` | Database work in transactions: order computation and locking, wallet ledger, rider actions, payments, streaks. |
| `src/routes/` | HTTP endpoints. |
| `scripts/seed.js` | Demo data built through the real services. |

## Key rules and where they live

- **Single source of truth:** `services/orders.js` → `computeOrdersForDate()`. It drives the rider route, the demand sheet and the cutoff lock.
- **Cutoff (8 PM IST) and lockout (7 AM IST):** `domain/time.js` and `domain/lockout.js`. They are configurable in `app_settings` and always evaluated on the server clock.
- **Never charge twice:** `services/wallet.js` → `postLedger()` (row lock and idempotency key), plus `services/deliveries.js` (lock the stop, `client_action_id` dedupe).
- **Never credit twice:** `services/payments.js` → `creditPayment()` (payment row lock and status check). The checkout callback and the webhook share this path.
