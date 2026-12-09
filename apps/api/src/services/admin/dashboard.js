// Today's delivery status per route (the admin home screen polls this every few seconds)
// and the daily report: revenue and not-delivered rate.
import { query } from '../../db.js';
import { addDays, istDate, lockoutInstantFor } from '../../domain/time.js';
import { getSettings } from '../settings.js';

export async function getTodayStatus(now = new Date()) {
  const settings = await getSettings();
  const today = istDate(now);
  const rows = (await query(
    `SELECT r.id AS route_id, coalesce(r.name, 'No route') AS route, u.name AS rider,
            count(*) FILTER (WHERE d.status = 'pending')::int AS pending,
            count(*) FILTER (WHERE d.status = 'delivered')::int AS delivered,
            count(*) FILTER (WHERE d.status = 'not_delivered')::int AS not_delivered,
            count(*) FILTER (WHERE d.status = 'skipped')::int AS skipped,
            max(d.delivered_at) AS last_delivered_at
       FROM deliveries d
       LEFT JOIN routes r ON r.id = d.route_id
       LEFT JOIN users u ON u.id = d.rider_id
      WHERE d.delivery_date = $1
      GROUP BY r.id, r.name, u.name
      ORDER BY coalesce(r.name, 'zzz')`,
    [today],
  )).rows;

  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  const totals = { pending: sum('pending'), delivered: sum('delivered'), not_delivered: sum('not_delivered'), skipped: sum('skipped') };
  const due = totals.pending + totals.delivered + totals.not_delivered; // stops that should get milk today

  return {
    date: today,
    server_now: now.toISOString(),
    lockout_at: lockoutInstantFor(today, settings).toISOString(),
    // The headline number: of today's stops, how many got their milk before the lockout.
    // (Delivered can only be marked before the lockout, so delivered = on time.)
    on_time_rate: due ? totals.delivered / due : null,
    totals: { ...totals, due },
    routes: rows,
  };
}

// One row per day for the last `days` days (today included).
export async function getDailyReport(days = 14, now = new Date()) {
  const to = istDate(now);
  const from = addDays(to, -(days - 1));
  const deliveries = (await query(
    `SELECT delivery_date AS date,
            count(*) FILTER (WHERE status = 'delivered')::int AS delivered,
            count(*) FILTER (WHERE status = 'not_delivered')::int AS not_delivered,
            count(*) FILTER (WHERE status = 'pending')::int AS pending,
            coalesce(sum(payable_paise) FILTER (WHERE status = 'delivered'), 0)::bigint AS revenue_paise,
            coalesce(sum(discount_paise) FILTER (WHERE status = 'delivered'), 0)::bigint AS discount_paise
       FROM deliveries WHERE delivery_date BETWEEN $1 AND $2
      GROUP BY delivery_date`,
    [from, to],
  )).rows;
  const recharges = (await query(
    `SELECT (paid_at AT TIME ZONE 'Asia/Kolkata')::date::text AS date, coalesce(sum(amount_paise), 0)::bigint AS recharges_paise
       FROM payments WHERE status = 'paid' AND (paid_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1 AND $2
      GROUP BY 1`,
    [from, to],
  )).rows;

  const byDate = Object.fromEntries(deliveries.map((d) => [d.date, d]));
  const rechargeByDate = Object.fromEntries(recharges.map((r) => [r.date, r.recharges_paise]));
  const out = [];
  for (let date = to; date >= from; date = addDays(date, -1)) {
    const d = byDate[date] || { delivered: 0, not_delivered: 0, pending: 0, revenue_paise: 0, discount_paise: 0 };
    const closed = d.delivered + d.not_delivered;
    out.push({
      date,
      delivered: d.delivered,
      not_delivered: d.not_delivered,
      pending: d.pending,
      not_delivered_rate: closed ? d.not_delivered / closed : null,
      revenue_paise: d.revenue_paise,
      discount_paise: d.discount_paise,
      recharges_paise: rechargeByDate[date] || 0,
    });
  }
  return { from, to, days: out };
}
