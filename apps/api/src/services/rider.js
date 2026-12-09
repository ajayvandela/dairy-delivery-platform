// The rider's route for today or tomorrow.
//
// Locked day (after the 8 PM cutoff): the stops are the stored `deliveries` rows, frozen at
// the cutoff. Their status changes as the rider marks them.
// Unlocked day (tomorrow, before the cutoff): a live preview from computeOrdersForDate(),
// the same function that locks the orders. A customer's skip disappears from the preview at once.
import { query } from '../db.js';
import { addDays, cutoffInstantFor, istDate, lockoutInstantFor } from '../domain/time.js';
import { computeOrdersForDate, isLockedInDb } from './orders.js';
import { getSettings } from './settings.js';

export async function getRiderRoute(riderId, day, now = new Date()) {
  const settings = await getSettings();
  const today = istDate(now);
  const date = day === 'tomorrow' ? addDays(today, 1) : today;
  const locked = await isLockedInDb({ query }, date);

  const routes = (await query(
    'SELECT id, name, hub_name FROM routes WHERE rider_id = $1 AND is_active ORDER BY name',
    [riderId],
  )).rows;

  const { stops, skippedCount } = locked
    ? await lockedStops(riderId, date)
    : await previewStops(routes.map((r) => r.id), date);

  const lockoutAt = lockoutInstantFor(date, settings);
  return {
    date,
    day: day === 'tomorrow' ? 'tomorrow' : 'today',
    locked, // false = preview: orders can still change until the cutoff
    routes,
    server_now: now.toISOString(),
    cutoff_at: cutoffInstantFor(date, settings).toISOString(),
    lockout_at: lockoutAt.toISOString(),
    past_lockout: now >= lockoutAt,
    late_sync_grace_minutes: settings.late_sync_grace_minutes,
    counts: {
      total: stops.length,
      delivered: stops.filter((s) => s.status === 'delivered').length,
      not_delivered: stops.filter((s) => s.status === 'not_delivered').length,
      pending: stops.filter((s) => s.status === 'pending').length,
      skipped: skippedCount,
    },
    load: loadSummary(stops),
    stops,
  };
}

// Stored stops for a locked date. Skipped customers are left off the route (only counted).
async function lockedStops(riderId, date) {
  const rows = (await query(
    `SELECT d.id, d.status, d.failure_reason, d.route_sequence, d.address_snapshot, d.delivered_at,
            d.payable_paise, d.bottles_collected, d.customer_id, u.name, u.phone,
            c.lat, c.lng, c.landmark, c.area, c.delivery_instruction, c.delivery_note, c.empty_bottles_due
       FROM deliveries d
       JOIN users u ON u.id = d.customer_id
       JOIN customers c ON c.user_id = d.customer_id
      WHERE d.rider_id = $1 AND d.delivery_date = $2
      ORDER BY d.route_sequence NULLS LAST, u.name`,
    [riderId, date],
  )).rows;

  const active = rows.filter((r) => r.status !== 'skipped');
  const items = (await query(
    `SELECT i.delivery_id, i.quantity, p.name, p.unit_label, p.category, p.is_returnable_bottle
       FROM delivery_items i JOIN products p ON p.id = i.product_id
      WHERE i.delivery_id = ANY($1)
      ORDER BY p.category, p.name`,
    [active.map((r) => r.id)],
  )).rows;

  const stops = active.map((r) => ({
    id: r.id,
    sequence: r.route_sequence,
    customer: { id: r.customer_id, name: r.name, phone: r.phone },
    address: r.address_snapshot,
    landmark: r.landmark,
    area: r.area,
    lat: r.lat,
    lng: r.lng,
    // Live, not snapshotted: a note the customer changed last night should reach the rider.
    instruction: r.delivery_instruction,
    note: r.delivery_note,
    bottles_to_collect: r.empty_bottles_due,
    items: items.filter((i) => i.delivery_id === r.id).map(shapeItem),
    status: r.status,
    failure_reason: r.failure_reason,
    delivered_at: r.delivered_at,
    bottles_collected: r.bottles_collected,
  }));
  return { stops, skippedCount: rows.length - active.length };
}

// Live preview for a date that is not locked yet. No delivery ids: nothing can be marked.
async function previewStops(routeIds, date) {
  if (routeIds.length === 0) return { stops: [], skippedCount: 0 };
  const all = (await computeOrdersForDate({ query }, date)).filter((s) => routeIds.includes(s.customer.route_id));
  const products = Object.fromEntries((await query('SELECT * FROM products')).rows.map((p) => [p.id, p]));
  const pending = all.filter((s) => s.status === 'pending');

  const stops = pending.map((s) => {
    const c = s.customer;
    return {
      id: null,
      sequence: c.route_sequence,
      customer: { id: c.user_id, name: c.name, phone: c.phone },
      address: [c.address_line, c.landmark, c.area, c.city, c.pincode].filter(Boolean).join(', '),
      landmark: c.landmark,
      area: c.area,
      lat: c.lat,
      lng: c.lng,
      instruction: c.delivery_instruction,
      note: c.delivery_note,
      bottles_to_collect: c.empty_bottles_due,
      items: s.lines.map((l) => shapeItem({ ...products[l.product_id], quantity: l.quantity })),
      status: 'pending',
      failure_reason: null,
      delivered_at: null,
      bottles_collected: 0,
    };
  });
  return { stops, skippedCount: all.length - pending.length };
}

function shapeItem(i) {
  return { name: i.name, unit_label: i.unit_label, category: i.category, quantity: i.quantity, returnable: i.is_returnable_bottle };
}

// What to pick up at the hub: totals per product across the route's stops.
function loadSummary(stops) {
  const totals = {};
  for (const stop of stops) {
    for (const item of stop.items) {
      const key = `${item.name}|${item.unit_label}`;
      totals[key] ||= { name: item.name, unit_label: item.unit_label, category: item.category, quantity: 0 };
      totals[key].quantity += item.quantity;
    }
  }
  return {
    items: Object.values(totals).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)),
    bottles_to_collect: stops.reduce((n, s) => n + (s.bottles_to_collect || 0), 0),
  };
}
