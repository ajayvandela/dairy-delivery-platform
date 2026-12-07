// Orders for a delivery date: one source of truth for the rider's route, the admin's
// demand sheet and the customer's "next delivery".
//
// Before the cutoff, everyone sees computeOrdersForDate() run live on the current
// subscriptions, skips, vacations and add-ons. So a skip drops off the route and the
// demand sheet at the same moment.
//
// At the cutoff, ensureLocked() freezes that same computation into `deliveries` and
// `delivery_items` rows (prices fixed at that moment). After that, reads use the stored rows.
import { query, withTx } from '../db.js';
import { buildOrderLines } from '../domain/pricing.js';
import { isOnVacation } from '../domain/schedule.js';
import { introRemainingDays } from '../domain/offers.js';
import { addDays, isDateLocked, isPastLockout, istDate } from '../domain/time.js';
import { getSettings } from './settings.js';
import { notify } from './notifications.js';
import { rupees } from './wallet.js';

const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));
const groupBy = (rows, key) => {
  const groups = {};
  for (const row of rows) (groups[row[key]] ||= []).push(row);
  return groups;
};

// Loads everything needed to price `date` for the given customers (or all active customers).
async function loadInputs(db, date, customerIds) {
  const customers = (await db.query(
    `SELECT c.*, u.name, u.phone
       FROM customers c JOIN users u ON u.id = c.user_id
      WHERE u.is_active AND u.role = 'consumer'
        AND ($1::uuid[] IS NULL OR c.user_id = ANY($1))`,
    [customerIds],
  )).rows;
  const ids = customers.map((c) => c.user_id);

  // One query at a time: a pg client inside a transaction runs queries sequentially anyway.
  const subs = await db.query(
    `SELECT * FROM subscriptions
      WHERE customer_id = ANY($1) AND start_date <= $2 AND (end_date IS NULL OR end_date >= $2)`,
    [ids, date],
  );
  const skips = await db.query('SELECT customer_id FROM delivery_skips WHERE customer_id = ANY($1) AND skip_date = $2', [ids, date]);
  const vacations = await db.query(
    `SELECT * FROM vacation_pauses
      WHERE customer_id = ANY($1) AND cancelled_at IS NULL AND start_date <= $2 AND end_date >= $2`,
    [ids, date],
  );
  const addons = await db.query(`SELECT * FROM addon_orders WHERE customer_id = ANY($1) AND delivery_date = $2 AND status = 'active'`, [ids, date]);
  const products = await db.query('SELECT * FROM products');
  // Customers who joined an intro offer, and how many intro days they have used before this date.
  const introRedemptions = await db.query(
    `SELECT r.customer_id, o.id AS offer_id, o.intro_days, o.intro_unit_price_paise, o.intro_category,
            (SELECT count(DISTINCT d.id)
               FROM deliveries d JOIN delivery_items i ON i.delivery_id = d.id
              WHERE d.customer_id = r.customer_id AND i.offer_id = o.id
                AND d.status IN ('pending', 'delivered') AND d.delivery_date < $2) AS days_used
       FROM offer_redemptions r JOIN offers o ON o.id = r.offer_id
      WHERE o.type = 'intro_price' AND r.customer_id = ANY($1)`,
    [ids, date],
  );
  // Money already promised to earlier locked-but-not-yet-delivered days.
  const reserved = await db.query(
    `SELECT customer_id, sum(payable_paise) AS reserved
       FROM deliveries
      WHERE customer_id = ANY($1) AND status = 'pending' AND delivery_date < $2
      GROUP BY customer_id`,
    [ids, date],
  );

  const subIds = subs.rows.map((s) => s.id);
  const changes = (await db.query(
    'SELECT * FROM subscription_quantity_changes WHERE subscription_id = ANY($1) AND effective_from <= $2',
    [subIds, date],
  )).rows;

  return {
    customers,
    subsByCustomer: groupBy(subs.rows, 'customer_id'),
    changes,
    skipped: new Set(skips.rows.map((r) => r.customer_id)),
    vacationsByCustomer: groupBy(vacations.rows, 'customer_id'),
    addonsByCustomer: groupBy(addons.rows, 'customer_id'),
    productsById: byId(products.rows),
    introByCustomer: Object.fromEntries(introRedemptions.rows.map((r) => [r.customer_id, r])),
    reservedByCustomer: Object.fromEntries(reserved.rows.map((r) => [r.customer_id, r.reserved])),
  };
}

// Computes (without saving) every stop for `date`.
// Each stop: { customer, status: 'pending' | 'skipped', failure_reason, skip_reason, lines, totals }
// Customers with nothing scheduled that day are left out.
export async function computeOrdersForDate(db, date, { customerIds = null } = {}) {
  const input = await loadInputs(db, date, customerIds);
  const stops = [];

  for (const customer of input.customers) {
    const id = customer.user_id;
    const intro = input.introByCustomer[id];
    const order = buildOrderLines({
      subscriptions: input.subsByCustomer[id] || [],
      changes: input.changes,
      addons: input.addonsByCustomer[id] || [],
      productsById: input.productsById,
      date,
      intro: intro && {
        offerId: intro.offer_id,
        unitPricePaise: intro.intro_unit_price_paise,
        category: intro.intro_category,
        remainingDays: introRemainingDays(intro, intro.days_used),
      },
    });
    if (order.lines.length === 0) continue;

    let status = 'pending';
    let failureReason = null;
    let skipReason = null;
    if (input.skipped.has(id)) {
      status = 'skipped';
      skipReason = 'skip';
    } else if (isOnVacation(input.vacationsByCustomer[id] || [], date)) {
      status = 'skipped';
      skipReason = 'vacation';
    } else {
      const available = customer.wallet_balance_paise - (input.reservedByCustomer[id] || 0);
      if (available < order.payable_paise) {
        status = 'skipped';
        failureReason = 'insufficient_balance';
        skipReason = 'insufficient_balance';
      }
    }

    stops.push({ customer, status, failure_reason: failureReason, skip_reason: skipReason, ...order });
  }

  // Route order: by route, then the stop sequence the admin set.
  stops.sort((a, b) =>
    String(a.customer.route_id).localeCompare(String(b.customer.route_id))
    || (a.customer.route_sequence ?? 9999) - (b.customer.route_sequence ?? 9999));
  return stops;
}

export async function isLockedInDb(db, date) {
  const { rowCount } = await db.query('SELECT 1 FROM daily_order_locks WHERE delivery_date = $1', [date]);
  return rowCount > 0;
}

// Freezes the orders for `date` once its cutoff has passed. Safe to call any number of times,
// from any number of requests at once: only the first caller writes the deliveries.
export async function ensureLocked(date, now = new Date()) {
  const settings = await getSettings();
  if (!isDateLocked(date, now, settings)) return { locked: false, created: false };
  if (await isLockedInDb({ query }, date)) return { locked: true, created: false };

  return withTx(async (client) => {
    // Concurrent callers wait on this insert; the losers get no row back and stop here.
    const claim = await client.query(
      `INSERT INTO daily_order_locks (delivery_date) VALUES ($1) ON CONFLICT DO NOTHING RETURNING delivery_date`,
      [date],
    );
    if (claim.rowCount === 0) return { locked: true, created: false };

    const routes = byId((await client.query('SELECT * FROM routes')).rows);
    const stops = await computeOrdersForDate(client, date);

    for (const stop of stops) {
      const c = stop.customer;
      const route = c.route_id ? routes[c.route_id] : null;
      const address = [c.address_line, c.landmark, c.area, c.city, c.pincode].filter(Boolean).join(', ');
      const isPending = stop.status === 'pending';

      const inserted = await client.query(
        `INSERT INTO deliveries
           (delivery_date, customer_id, route_id, rider_id, route_sequence, status, failure_reason,
            address_snapshot, instruction_snapshot, total_paise, discount_paise, payable_paise)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (customer_id, delivery_date) DO NOTHING
         RETURNING id`,
        [date, c.user_id, c.route_id, route?.rider_id ?? null, c.route_sequence, stop.status, stop.failure_reason,
          address, [c.delivery_instruction, c.delivery_note].filter(Boolean).join(' - '),
          isPending ? stop.total_paise : 0, isPending ? stop.discount_paise : 0, isPending ? stop.payable_paise : 0],
      );
      if (inserted.rowCount === 0 || !isPending) {
        if (stop.failure_reason === 'insufficient_balance') {
          await notify(client, c.user_id, {
            type: 'low_balance_skip',
            title: 'Delivery skipped: low balance',
            body: `Your wallet could not cover ${rupees(stop.payable_paise)} for ${date}. Recharge to resume deliveries.`,
            data: { date },
          });
        }
        continue;
      }

      const deliveryId = inserted.rows[0].id;
      for (const line of stop.lines) {
        await client.query(
          `INSERT INTO delivery_items
             (delivery_id, product_id, source, subscription_id, addon_id, offer_id,
              quantity, unit_price_paise, discount_paise, line_total_paise)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [deliveryId, line.product_id, line.source, line.subscription_id, line.addon_id, line.offer_id,
            line.quantity, line.unit_price_paise, line.discount_paise, line.line_total_paise],
        );
      }
    }

    return { locked: true, created: true, stops: stops.length };
  });
}

// After the rider lockout, every stop still open becomes "missed delivery window".
// The customer is not charged (charges only happen on Delivered).
export async function finalizeLockout(date, now = new Date()) {
  const settings = await getSettings();
  if (!isPastLockout(date, now, settings)) return { finalized: 0 };

  return withTx(async (client) => {
    const { rows } = await client.query(
      `UPDATE deliveries SET status = 'not_delivered', failure_reason = 'missed_delivery_window'
        WHERE delivery_date = $1 AND status = 'pending'
        RETURNING id, customer_id`,
      [date],
    );
    for (const row of rows) {
      await notify(client, row.customer_id, {
        type: 'not_delivered',
        title: 'We missed your delivery today',
        body: 'Sorry, our rider could not reach you before 7 AM. You have not been charged.',
        data: { deliveryId: row.id, date },
      });
    }
    return { finalized: rows.length };
  });
}

// Brings stored data up to date with the clock: locks today (if missed) and tomorrow
// (once past the cutoff), and closes today's stops after the lockout. Called by the
// cron tick and lazily before reads, so correctness never depends on the cron alone.
export async function syncWithClock(now = new Date()) {
  const today = istDate(now);
  const tomorrow = addDays(today, 1);
  const todayLock = await ensureLocked(today, now);
  const tomorrowLock = await ensureLocked(tomorrow, now);
  const lockout = await finalizeLockout(today, now);
  return { today, tomorrow, todayLock, tomorrowLock, lockout };
}
