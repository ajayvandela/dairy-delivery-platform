// What the consumer app reads: profile, home summary, calendar, wallet, statement, offers.
import { DateTime } from 'luxon';
import { query, withTx } from '../db.js';
import {
  IST, addDays, cutoffInstantFor, formatDate, formatTime, istDate, lockoutInstantFor,
} from '../domain/time.js';
import { daysCovered } from '../domain/wallet.js';
import { canUseOffer, introRemainingDays } from '../domain/offers.js';
import { badRequest, notFound } from '../errors.js';
import { getSettings } from './settings.js';
import { changeTiming, planCustomerDays } from './orders.js';
import { loadOffers, loadCustomerOfferCtx } from './offers.js';
import { rupees } from './wallet.js';

// ---------- Profile / onboarding ----------

async function pickRoute(client, area) {
  // Prefer the route that already serves this area, else the least busy route.
  const sameArea = (await client.query(
    `SELECT route_id, count(*) AS n FROM customers
      WHERE route_id IS NOT NULL AND lower(area) = lower($1)
      GROUP BY route_id ORDER BY n DESC LIMIT 1`,
    [area || ''],
  )).rows[0];
  if (sameArea) return sameArea.route_id;
  const leastBusy = (await client.query(
    `SELECT r.id FROM routes r LEFT JOIN customers c ON c.route_id = r.id
      WHERE r.is_active GROUP BY r.id ORDER BY count(c.user_id), r.created_at LIMIT 1`,
  )).rows[0];
  return leastBusy?.id ?? null;
}

export async function saveProfile(customerId, input) {
  return withTx(async (client) => {
    if (input.name) await client.query('UPDATE users SET name = $2 WHERE id = $1', [customerId, input.name]);

    const existing = (await client.query('SELECT * FROM customers WHERE user_id = $1 FOR UPDATE', [customerId])).rows[0];
    if (!existing) {
      if (!input.address_line) throw badRequest('Address is required');
      const routeId = await pickRoute(client, input.area);
      const nextSeq = routeId
        ? (await client.query('SELECT coalesce(max(route_sequence), 0) + 1 AS n FROM customers WHERE route_id = $1', [routeId])).rows[0].n
        : null;
      await client.query(
        `INSERT INTO customers (user_id, address_line, landmark, area, city, pincode, lat, lng,
                                delivery_instruction, delivery_note, route_id, route_sequence)
         VALUES ($1, $2, $3, $4, COALESCE($5, 'Bengaluru'), $6, $7, $8, COALESCE($9, 'ring_bell'), $10, $11, $12)`,
        [customerId, input.address_line, input.landmark ?? null, input.area ?? null, input.city ?? null, input.pincode ?? null,
          input.lat ?? null, input.lng ?? null, input.delivery_instruction ?? null, input.delivery_note ?? null, routeId, nextSeq],
      );
    } else {
      const fields = ['address_line', 'landmark', 'area', 'city', 'pincode', 'lat', 'lng', 'delivery_instruction', 'delivery_note'];
      const updates = fields.filter((f) => input[f] !== undefined);
      if (updates.length) {
        await client.query(
          `UPDATE customers SET ${updates.map((f, i) => `${f} = $${i + 2}`).join(', ')} WHERE user_id = $1`,
          [customerId, ...updates.map((f) => input[f])],
        );
      }
    }
    return getProfile(customerId, client);
  });
}

export async function getProfile(customerId, db = { query }) {
  const row = (await db.query(
    `SELECT u.id, u.name, u.phone, c.address_line, c.landmark, c.area, c.city, c.pincode, c.lat, c.lng,
            c.delivery_instruction, c.delivery_note, c.route_id, c.wallet_balance_paise, c.empty_bottles_due,
            c.current_streak, c.longest_streak
       FROM users u LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.id = $1`,
    [customerId],
  )).rows[0];
  if (!row) throw notFound('Customer not found');
  return { ...row, onboarded: row.address_line != null };
}

// ---------- Home ----------

function itemsFromLines(lines, productsById) {
  return lines.map((l) => ({
    product_id: l.product_id,
    name: productsById[l.product_id]?.name,
    unit_label: productsById[l.product_id]?.unit_label,
    category: productsById[l.product_id]?.category,
    quantity: l.quantity,
    line_total_paise: l.line_total_paise,
    discount_paise: l.discount_paise,
    source: l.source,
  }));
}

async function storedDeliveries(customerId, from, to) {
  const rows = (await query(
    `SELECT d.*, coalesce(json_agg(json_build_object(
              'product_id', i.product_id, 'name', p.name, 'unit_label', p.unit_label, 'category', p.category, 'quantity', i.quantity,
              'line_total_paise', i.line_total_paise, 'discount_paise', i.discount_paise, 'source', i.source))
              FILTER (WHERE i.id IS NOT NULL), '[]') AS items
       FROM deliveries d
       LEFT JOIN delivery_items i ON i.delivery_id = d.id
       LEFT JOIN products p ON p.id = i.product_id
      WHERE d.customer_id = $1 AND d.delivery_date BETWEEN $2 AND $3
      GROUP BY d.id ORDER BY d.delivery_date`,
    [customerId, from, to],
  )).rows;
  return rows;
}

export async function getHome(customerId, now = new Date()) {
  const settings = await getSettings();
  const profile = await getProfile(customerId);
  const today = istDate(now);
  const tomorrow = addDays(today, 1);
  const t = await changeTiming(now);
  const products = Object.fromEntries((await query('SELECT * FROM products')).rows.map((p) => [p.id, p]));

  // Days already locked (today, maybe tomorrow) come from stored rows; later days are planned live.
  const stored = await storedDeliveries(customerId, today, addDays(today, 1));
  const planned = await planCustomerDays({ query }, customerId, t.effectiveFrom, addDays(t.effectiveFrom, 13), { ignoreBalance: true });

  // Next delivery: today's if it is still on its way, else the next scheduled day.
  const lockoutToday = lockoutInstantFor(today, settings);
  const upcomingStored = stored.filter((d) => d.status === 'pending' && (d.delivery_date > today || now < lockoutToday));
  let nextDelivery = null;
  if (upcomingStored[0]) {
    const d = upcomingStored[0];
    nextDelivery = { date: d.delivery_date, label: formatDate(d.delivery_date), locked: true, items: d.items, payable_paise: d.payable_paise, discount_paise: d.discount_paise };
  } else {
    const p = planned.find((d) => d.status === 'pending');
    if (p) nextDelivery = { date: p.date, label: formatDate(p.date), locked: false, items: itemsFromLines(p.lines, products), payable_paise: p.payable_paise, discount_paise: p.discount_paise };
  }
  const tomorrowStatus = stored.find((d) => d.delivery_date === tomorrow)?.status
    ?? planned.find((d) => d.date === tomorrow)?.status ?? null;

  // Low balance: how many upcoming delivery days the wallet still pays for.
  const costs = [
    ...upcomingStored.map((d) => d.payable_paise),
    ...planned.filter((d) => d.status === 'pending').map((d) => d.payable_paise),
  ].filter((c) => c > 0);
  const covered = daysCovered(profile.wallet_balance_paise ?? 0, costs);
  const lowBalance = costs.length > 0 && covered < settings.low_balance_warning_days;

  // Streak, badges, next milestone.
  const milestones = (await query('SELECT * FROM milestones WHERE is_active ORDER BY streak_days')).rows;
  const earned = (await query(
    `SELECT m.name, m.badge_icon, m.streak_days, cm.achieved_at
       FROM customer_milestones cm JOIN milestones m ON m.id = cm.milestone_id
      WHERE cm.customer_id = $1 ORDER BY m.streak_days`,
    [customerId],
  )).rows;
  const earnedDays = new Set(earned.map((e) => e.streak_days));
  const next = milestones.find((m) => !earnedDays.has(m.streak_days));
  const currentStreak = profile.current_streak ?? 0;

  // Streak at risk: the next day that is not locked yet will be skipped for low balance
  // when it locks (money already promised to locked days is set aside first), and a
  // low-balance skip resets the streak.
  const nextOpenDay = planned.find((d) => d.status === 'pending' && d.payable_paise > 0);
  const lockedCost = upcomingStored.reduce((sum, d) => sum + Number(d.payable_paise), 0);
  const atRisk = Boolean(currentStreak > 0 && nextOpenDay
    && (profile.wallet_balance_paise ?? 0) - lockedCost < nextOpenDay.payable_paise);
  let atRiskMessage = null;
  if (atRisk) {
    const cutoffDate = addDays(nextOpenDay.date, -1);
    const when = cutoffDate === today ? 'tonight' : `on ${formatDate(cutoffDate)}`;
    atRiskMessage = `Recharge before ${formatTime(settings.order_cutoff_time)} ${when} to keep your ${currentStreak}-day streak. `
      + `Your balance can't pay for ${formatDate(nextOpenDay.date)} (${rupees(nextOpenDay.payable_paise)}), and a missed payment resets it.`;
  }

  // A milestone the customer hasn't seen yet: shown as a celebration card until dismissed.
  const celebration = (await query(
    `SELECT id, title, body, created_at FROM notifications
      WHERE user_id = $1 AND type = 'milestone' AND read_at IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    [customerId],
  )).rows[0] ?? null;

  const unread = (await query('SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [customerId])).rows[0].n;
  const hasSubscription = (await query(
    `SELECT 1 FROM subscriptions WHERE customer_id = $1 AND status = 'active' AND (end_date IS NULL OR end_date >= $2) LIMIT 1`,
    [customerId, today],
  )).rowCount > 0;

  return {
    today,
    tomorrow,
    profile,
    has_subscription: hasSubscription,
    next_delivery: nextDelivery,
    tomorrow_status: tomorrowStatus,
    wallet: {
      balance_paise: profile.wallet_balance_paise ?? 0,
      days_covered: covered,
      low_balance: lowBalance,
      warning: lowBalance
        ? covered === 0
          ? `Your balance can't pay for your next delivery (${rupees(costs[0])}). Recharge to avoid a missed delivery.`
          : `Your balance covers only ${covered} more delivery day${covered === 1 ? '' : 's'}. Recharge to keep your milk coming.`
        : null,
    },
    streak: {
      current: currentStreak,
      longest: profile.longest_streak ?? 0,
      badges: earned,
      next_milestone: next ? { name: next.name, streak_days: next.streak_days, badge_icon: next.badge_icon, reward_paise: Number(next.reward_paise), remaining: Math.max(0, next.streak_days - currentStreak) } : null,
      at_risk: atRisk,
      at_risk_message: atRiskMessage,
    },
    celebration,
    cutoff: {
      time: formatTime(settings.order_cutoff_time),
      next_cutoff_at: cutoffInstantFor(t.effectiveFrom, settings).toISOString(),
      first_editable_date: t.effectiveFrom,
      first_editable_label: formatDate(t.effectiveFrom),
      after_cutoff: t.afterCutoff,
    },
    bottles_due: profile.empty_bottles_due ?? 0,
    unread_notifications: unread,
  };
}

// ---------- Calendar ----------

export async function getCalendar(customerId, month, now = new Date()) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest('month must look like 2026-12');
  const settings = await getSettings();
  const first = `${month}-01`;
  const last = DateTime.fromISO(first, { zone: IST }).endOf('month').toISODate();
  const t = await changeTiming(now);

  const days = (await storedDeliveries(customerId, first, last)).map((d) => ({
    date: d.delivery_date,
    status: d.status === 'pending' ? 'scheduled' : d.status,
    reason: d.failure_reason,
    locked: true,
    items: d.items,
    payable_paise: d.payable_paise,
    discount_paise: d.discount_paise,
  }));

  const planFrom = t.effectiveFrom > first ? t.effectiveFrom : first;
  const planTo = last < addDays(istDate(now), 62) ? last : addDays(istDate(now), 62);
  if (planFrom <= planTo) {
    const products = Object.fromEntries((await query('SELECT * FROM products')).rows.map((p) => [p.id, p]));
    for (const p of await planCustomerDays({ query }, customerId, planFrom, planTo)) {
      days.push({
        date: p.date,
        status: p.status === 'pending' ? 'scheduled' : 'skipped',
        reason: p.skip_reason,
        locked: false,
        items: itemsFromLines(p.lines, products),
        payable_paise: p.status === 'pending' ? p.payable_paise : 0,
        discount_paise: p.discount_paise,
      });
    }
  }

  days.sort((a, b) => a.date.localeCompare(b.date));
  return { month, today: istDate(now), days };
}

// ---------- Wallet and statement ----------

const ENTRY_LABEL = {
  recharge: 'Recharge', offer_bonus: 'Offer bonus', delivery_charge: 'Delivery', milestone_reward: 'Streak reward',
  refund: 'Refund', admin_credit: 'Credit from Worli Dairy', admin_debit: 'Adjustment', reversal: 'Reversal',
};

function shapeEntry(e) {
  return {
    id: e.id, type: e.type, label: ENTRY_LABEL[e.type] ?? e.type, amount_paise: e.amount_paise,
    balance_after_paise: e.balance_after_paise, description: e.description, reason: e.reason,
    offer_name: e.offer_name ?? null, saved_paise: e.saved_paise ?? 0, created_at: e.created_at,
  };
}

const ENTRIES_SQL = `
  SELECT w.*, o.name AS offer_name, coalesce(d.discount_paise, 0) AS saved_paise
    FROM wallet_transactions w
    LEFT JOIN offers o ON o.id = w.offer_id
    LEFT JOIN deliveries d ON d.id = w.delivery_id
   WHERE w.customer_id = $1`;

export async function getWallet(customerId) {
  const profile = await getProfile(customerId);
  const entries = (await query(`${ENTRIES_SQL} ORDER BY w.created_at DESC LIMIT 100`, [customerId])).rows.map(shapeEntry);
  const savings = (await query(
    `SELECT coalesce(sum(discount_paise), 0)::bigint AS from_offers FROM deliveries WHERE customer_id = $1 AND status = 'delivered'`,
    [customerId],
  )).rows[0].from_offers;
  const bonuses = (await query(
    `SELECT coalesce(sum(amount_paise), 0)::bigint AS n FROM wallet_transactions WHERE customer_id = $1 AND type IN ('offer_bonus', 'milestone_reward')`,
    [customerId],
  )).rows[0].n;
  return { balance_paise: profile.wallet_balance_paise ?? 0, total_saved_paise: savings + bonuses, entries };
}

export async function getStatement(customerId, month) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest('month must look like 2026-12');
  const start = DateTime.fromISO(`${month}-01`, { zone: IST });
  const from = start.toJSDate();
  const to = start.plus({ months: 1 }).toJSDate();

  const opening = (await query(
    `SELECT balance_after_paise FROM wallet_transactions WHERE customer_id = $1 AND created_at < $2
      ORDER BY created_at DESC LIMIT 1`,
    [customerId, from],
  )).rows[0]?.balance_after_paise ?? 0;
  const entries = (await query(`${ENTRIES_SQL} AND w.created_at >= $2 AND w.created_at < $3 ORDER BY w.created_at`, [customerId, from, to]))
    .rows.map(shapeEntry);
  const sum = (types) => entries.filter((e) => types.includes(e.type)).reduce((n, e) => n + e.amount_paise, 0);

  return {
    month,
    opening_balance_paise: opening,
    closing_balance_paise: entries.length ? entries[entries.length - 1].balance_after_paise : opening,
    totals: {
      recharges_paise: sum(['recharge']),
      deliveries_paise: -sum(['delivery_charge']),
      bonuses_and_rewards_paise: sum(['offer_bonus', 'milestone_reward']),
      refunds_and_credits_paise: sum(['refund', 'admin_credit']),
      offer_savings_paise: entries.reduce((n, e) => n + (e.type === 'delivery_charge' ? e.saved_paise : 0), 0),
      deliveries_count: entries.filter((e) => e.type === 'delivery_charge').length,
    },
    entries,
  };
}

// ---------- Offers ----------

export async function getOffers(customerId, now = new Date()) {
  const offers = await loadOffers({ query }, ['intro_price', 'recharge_bonus']);
  const ctx = await loadCustomerOfferCtx({ query }, customerId);
  const joinedIntro = (await query(
    `SELECT o.*, (SELECT count(DISTINCT d.id) FROM deliveries d JOIN delivery_items i ON i.delivery_id = d.id
                   WHERE d.customer_id = $1 AND i.offer_id = o.id AND d.status IN ('pending', 'delivered')) AS days_used
       FROM offer_redemptions r JOIN offers o ON o.id = r.offer_id
      WHERE r.customer_id = $1 AND o.type = 'intro_price' LIMIT 1`,
    [customerId],
  )).rows[0];

  return {
    intro: joinedIntro
      ? { id: joinedIntro.id, name: joinedIntro.name, description: joinedIntro.description, joined: true, days_left: introRemainingDays(joinedIntro, joinedIntro.days_used) }
      : (() => {
        const o = offers.find((x) => x.type === 'intro_price' && canUseOffer(x, ctx, now).ok);
        return o ? { id: o.id, name: o.name, description: o.description, joined: false, days_left: o.intro_days, unit_price_paise: o.intro_unit_price_paise, category: o.intro_category } : null;
      })(),
    recharge_bonuses: offers
      .filter((o) => o.type === 'recharge_bonus' && o.is_active && (!o.ends_at || now < new Date(o.ends_at)) && now >= new Date(o.starts_at))
      .map((o) => {
        const check = canUseOffer(o, ctx, now);
        return {
          id: o.id, name: o.name, description: o.description, min_recharge_paise: o.min_recharge_paise,
          bonus_paise: o.bonus_paise, available: check.ok, reason: check.ok ? null : check.reason,
        };
      }),
  };
}

// ---------- Notifications ----------

export async function getNotifications(userId) {
  return (await query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [userId])).rows;
}

// Marks the given notifications read, or all of them when ids is empty.
export async function markNotificationsRead(userId, ids = []) {
  if (ids.length) {
    await query(
      'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2) AND read_at IS NULL',
      [userId, ids],
    );
  } else {
    await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [userId]);
  }
}
