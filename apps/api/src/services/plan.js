// Changes a customer makes to their plan: subscriptions, skips, vacations and add-ons.
//
// The cutoff rule (8 PM IST, configurable): tomorrow can be changed until the cutoff;
// after it, tomorrow is locked and changes apply from the day after tomorrow.
//   - Ongoing changes (new subscription, quantity, cancel, vacation) move to the first open
//     date automatically, and the response says so.
//   - One-day actions (skip a day, add-on for a day) on a locked date are refused with
//     409 date_locked plus the next open date, so the app can ask "skip Thu instead?"
//     rather than silently skipping a different day.
import { query, withTx } from '../db.js';
import { addDays, formatDate, formatTime, istDate } from '../domain/time.js';
import { quantityOn } from '../domain/schedule.js';
import { canUseOffer } from '../domain/offers.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { changeTiming, planCustomerDays } from './orders.js';
import { loadOffers, loadCustomerOfferCtx, redeemOffer } from './offers.js';

const MAX_VACATION_DAYS = 90;

const timing = (now) => changeTiming(now);

function dateLocked(date, settings, nextOpen) {
  return conflict(
    'date_locked',
    `Orders for ${formatDate(date)} locked at ${formatTime(settings.order_cutoff_time)} the night before.`,
    { requestedDate: date, nextAvailableDate: nextOpen, nextAvailableLabel: formatDate(nextOpen) },
  );
}

async function ownSubscription(db, customerId, subscriptionId) {
  const sub = (await db.query('SELECT * FROM subscriptions WHERE id = $1 AND customer_id = $2', [subscriptionId, customerId])).rows[0];
  if (!sub) throw notFound('Subscription not found');
  return sub;
}

async function activeProduct(db, productId) {
  const product = (await db.query('SELECT * FROM products WHERE id = $1 AND is_active', [productId])).rows[0];
  if (!product) throw badRequest('That product is not available');
  return product;
}

// ---------- Subscriptions ----------

export async function createSubscription(customerId, input, now = new Date()) {
  const t = await timing(now);
  const startDate = !input.start_date || input.start_date < t.effectiveFrom ? t.effectiveFrom : input.start_date;
  const shifted = Boolean(input.start_date && input.start_date < t.effectiveFrom);

  return withTx(async (client) => {
    const product = await activeProduct(client, input.product_id);
    const duplicate = await client.query(
      `SELECT 1 FROM subscriptions WHERE customer_id = $1 AND product_id = $2 AND status = 'active'
          AND (end_date IS NULL OR end_date >= $3)`,
      [customerId, product.id, startDate],
    );
    if (duplicate.rowCount > 0) {
      throw conflict('already_subscribed', `You already subscribe to ${product.name} ${product.unit_label}. Change its quantity instead.`);
    }

    const sub = (await client.query(
      `INSERT INTO subscriptions (customer_id, product_id, quantity, frequency, weekdays, start_date)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [customerId, product.id, input.quantity, input.frequency, input.frequency === 'weekdays' ? input.weekdays : null, startDate],
    )).rows[0];

    // New subscribers get the intro offer automatically, if they qualify (server-side rules only).
    let introOffer = null;
    const intro = (await loadOffers(client, ['intro_price'])).find((o) => o.intro_category === product.category);
    if (intro) {
      const ctx = await loadCustomerOfferCtx(client, customerId);
      const alreadyJoinedAnIntro = (await client.query(
        `SELECT 1 FROM offer_redemptions r JOIN offers o ON o.id = r.offer_id
          WHERE r.customer_id = $1 AND o.type = 'intro_price'`,
        [customerId],
      )).rowCount > 0;
      if (!alreadyJoinedAnIntro && canUseOffer(intro, ctx, now).ok) {
        await redeemOffer(client, intro, customerId, { subscriptionId: sub.id }, now);
        introOffer = { id: intro.id, name: intro.name, description: intro.description, days: intro.intro_days };
      }
    }

    // Explain the cutoff only when it actually moved the start; a chosen later date is kept as is.
    const message = shifted || (!input.start_date && t.afterCutoff)
      ? `${t.message.replace('This change applies', 'Your subscription starts')}`
      : `Your subscription starts ${formatDate(startDate)}.`;
    return { subscription: sub, effectiveFrom: startDate, message, introOffer };
  });
}

export async function changeQuantity(customerId, subscriptionId, quantity, now = new Date()) {
  const t = await timing(now);
  return withTx(async (client) => {
    const sub = await ownSubscription(client, customerId, subscriptionId);
    if (sub.status !== 'active') throw conflict('subscription_cancelled', 'This subscription is cancelled');

    if (sub.start_date >= t.effectiveFrom) {
      // Not started yet: just change it.
      await client.query('UPDATE subscriptions SET quantity = $2 WHERE id = $1', [sub.id, quantity]);
      return { effectiveFrom: sub.start_date, message: `Updated. Your first delivery on ${formatDate(sub.start_date)} will have ${quantity}.` };
    }
    await client.query(
      `INSERT INTO subscription_quantity_changes (subscription_id, effective_from, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (subscription_id, effective_from) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [sub.id, t.effectiveFrom, quantity],
    );
    return { effectiveFrom: t.effectiveFrom, message: t.message };
  });
}

export async function cancelSubscription(customerId, subscriptionId, now = new Date()) {
  const t = await timing(now);
  return withTx(async (client) => {
    const sub = await ownSubscription(client, customerId, subscriptionId);
    if (sub.status === 'cancelled') return { effectiveFrom: t.effectiveFrom, message: 'Already cancelled.' };

    if (sub.start_date >= t.effectiveFrom) {
      await client.query(`UPDATE subscriptions SET status = 'cancelled', end_date = NULL WHERE id = $1`, [sub.id]);
      return { effectiveFrom: t.effectiveFrom, message: 'Subscription cancelled before its first delivery.' };
    }
    const lastDay = addDays(t.effectiveFrom, -1);
    await client.query(`UPDATE subscriptions SET status = 'cancelled', end_date = $2 WHERE id = $1`, [sub.id, lastDay]);
    return {
      effectiveFrom: t.effectiveFrom,
      message: `Cancelled. Your last delivery is ${formatDate(lastDay)}${t.afterCutoff ? ' (already locked at the cutoff)' : ''}.`,
    };
  });
}

// ---------- One-day actions: skip and add-on ----------

function resolveOneDay(requested, now, t) {
  const date = requested || addDays(istDate(now), 1);
  // effectiveFrom is the first open date (today and a locked tomorrow are before it).
  if (date < t.effectiveFrom) throw dateLocked(date, t.settings, t.effectiveFrom);
  return date;
}

export async function skipDate(customerId, requestedDate, now = new Date()) {
  const t = await timing(now);
  const date = resolveOneDay(requestedDate, now, t);

  const [day] = await planCustomerDays({ query }, customerId, date, date, { ignoreBalance: true });
  if (!day) throw conflict('nothing_scheduled', `You have no delivery on ${formatDate(date)}.`);
  if (day.skip_reason === 'vacation') throw conflict('on_vacation', `${formatDate(date)} is already inside your vacation.`);

  await query(
    'INSERT INTO delivery_skips (customer_id, skip_date) VALUES ($1, $2) ON CONFLICT (customer_id, skip_date) DO NOTHING',
    [customerId, date],
  );
  return { date, message: `Skipped ${formatDate(date)}. You won't be charged for it.` };
}

export async function unskipDate(customerId, date, now = new Date()) {
  const t = await timing(now);
  resolveOneDay(date, now, t);
  await query('DELETE FROM delivery_skips WHERE customer_id = $1 AND skip_date = $2', [customerId, date]);
  return { date, message: `${formatDate(date)} is back on.` };
}

export async function addAddon(customerId, { product_id: productId, quantity, date: requestedDate }, now = new Date()) {
  const t = await timing(now);
  const date = resolveOneDay(requestedDate, now, t);
  const product = await activeProduct({ query }, productId);
  const addon = (await query(
    `INSERT INTO addon_orders (customer_id, product_id, quantity, delivery_date) VALUES ($1, $2, $3, $4) RETURNING *`,
    [customerId, product.id, quantity, date],
  )).rows[0];
  return { addon, date, message: `Added ${quantity} × ${product.name} (${product.unit_label}) for ${formatDate(date)}.` };
}

export async function cancelAddon(customerId, addonId, now = new Date()) {
  const t = await timing(now);
  const addon = (await query('SELECT * FROM addon_orders WHERE id = $1 AND customer_id = $2', [addonId, customerId])).rows[0];
  if (!addon) throw notFound('Add-on not found');
  resolveOneDay(addon.delivery_date, now, t);
  await query(`UPDATE addon_orders SET status = 'cancelled' WHERE id = $1`, [addon.id]);
  return { message: 'Add-on removed.' };
}

// ---------- Vacations ----------

export async function addVacation(customerId, { start_date: start, end_date: end }, now = new Date()) {
  const t = await timing(now);
  if (end < start) throw badRequest('The vacation must end on or after its start date');
  const startDate = start < t.effectiveFrom ? t.effectiveFrom : start;
  if (end < startDate) throw dateLocked(end, t.settings, t.effectiveFrom);
  if (addDays(startDate, MAX_VACATION_DAYS) < end) throw badRequest(`A vacation can be at most ${MAX_VACATION_DAYS} days`);

  const overlap = await query(
    `SELECT 1 FROM vacation_pauses WHERE customer_id = $1 AND cancelled_at IS NULL AND start_date <= $3 AND end_date >= $2`,
    [customerId, startDate, end],
  );
  if (overlap.rowCount > 0) throw conflict('vacation_overlap', 'This overlaps a vacation you already have');

  const vacation = (await query(
    'INSERT INTO vacation_pauses (customer_id, start_date, end_date) VALUES ($1, $2, $3) RETURNING *',
    [customerId, startDate, end],
  )).rows[0];
  const moved = startDate !== start;
  return {
    vacation,
    effectiveFrom: startDate,
    message: moved
      ? `${t.message.replace('This change applies', 'Your vacation pause starts')} Deliveries resume after ${formatDate(end)}.`
      : `Deliveries paused from ${formatDate(startDate)} to ${formatDate(end)}.`,
  };
}

export async function cancelVacation(customerId, vacationId, now = new Date()) {
  const t = await timing(now);
  const v = (await query('SELECT * FROM vacation_pauses WHERE id = $1 AND customer_id = $2 AND cancelled_at IS NULL', [vacationId, customerId])).rows[0];
  if (!v) throw notFound('Vacation not found');

  if (v.start_date >= t.effectiveFrom) {
    await query('UPDATE vacation_pauses SET cancelled_at = $2 WHERE id = $1', [v.id, now]);
    return { message: 'Vacation cancelled.' };
  }
  if (v.end_date < t.effectiveFrom) throw conflict('vacation_over', 'This vacation has already ended');
  const newEnd = addDays(t.effectiveFrom, -1);
  await query('UPDATE vacation_pauses SET end_date = $2 WHERE id = $1', [v.id, newEnd]);
  return { message: `Deliveries resume ${formatDate(t.effectiveFrom)}.${t.afterCutoff ? ' (Tomorrow was already locked at the cutoff.)' : ''}` };
}

// ---------- Reading the plan ----------

const FREQUENCY_LABEL = { daily: 'Every day', alternate_days: 'Alternate days' };
const WEEKDAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function frequencyLabel(sub) {
  if (sub.frequency === 'weekdays') return (sub.weekdays || []).map((d) => WEEKDAY[d]).join(', ');
  return FREQUENCY_LABEL[sub.frequency];
}

export async function getPlan(customerId, now = new Date()) {
  const t = await timing(now);
  const today = istDate(now);

  const subs = (await query(
    `SELECT s.*, p.name AS product_name, p.unit_label, p.price_paise, p.category, p.is_active AS product_active
       FROM subscriptions s JOIN products p ON p.id = s.product_id
      WHERE s.customer_id = $1 AND s.status = 'active' AND (s.end_date IS NULL OR s.end_date >= $2)
      ORDER BY s.created_at`,
    [customerId, today],
  )).rows;
  const changes = (await query(
    'SELECT * FROM subscription_quantity_changes WHERE subscription_id = ANY($1) ORDER BY effective_from',
    [subs.map((s) => s.id)],
  )).rows;

  const subscriptions = subs.map((s) => {
    const upcoming = changes.filter((c) => c.subscription_id === s.id && c.effective_from >= t.effectiveFrom);
    return {
      id: s.id,
      product: { id: s.product_id, name: s.product_name, unit_label: s.unit_label, price_paise: s.price_paise, category: s.category, is_active: s.product_active },
      quantity: quantityOn(s, changes, addDays(t.effectiveFrom, -1)),
      quantity_from_next_change: upcoming[0] ? { quantity: upcoming[0].quantity, from: upcoming[0].effective_from } : null,
      frequency: s.frequency,
      weekdays: s.weekdays,
      frequency_label: frequencyLabel(s),
      start_date: s.start_date,
      end_date: s.end_date,
    };
  });

  const skips = (await query(
    'SELECT skip_date FROM delivery_skips WHERE customer_id = $1 AND skip_date > $2 ORDER BY skip_date',
    [customerId, today],
  )).rows.map((r) => ({ date: r.skip_date, label: formatDate(r.skip_date), can_undo: r.skip_date >= t.effectiveFrom }));
  const vacations = (await query(
    `SELECT * FROM vacation_pauses WHERE customer_id = $1 AND cancelled_at IS NULL AND end_date >= $2 ORDER BY start_date`,
    [customerId, today],
  )).rows;
  const addons = (await query(
    `SELECT a.*, p.name AS product_name, p.unit_label, p.price_paise, p.category
       FROM addon_orders a JOIN products p ON p.id = a.product_id
      WHERE a.customer_id = $1 AND a.status = 'active' AND a.delivery_date >= $2
      ORDER BY a.delivery_date`,
    [customerId, today],
  )).rows.map((a) => ({ ...a, can_cancel: a.delivery_date >= t.effectiveFrom }));

  return {
    subscriptions,
    skips,
    vacations,
    addons,
    cutoff: {
      time: formatTime(t.settings.order_cutoff_time),
      first_editable_date: t.effectiveFrom,
      first_editable_label: formatDate(t.effectiveFrom),
      after_cutoff: t.afterCutoff,
      message: t.message,
    },
  };
}
