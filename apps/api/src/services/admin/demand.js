// The demand sheet: how much of each product to procure and pack for a delivery date.
//
// Before the cutoff it is computed live by computeOrdersForDate(), the same function that
// later locks the orders, so a customer's skip leaves the sheet at once. After the cutoff it
// reads the frozen delivery_items, and stops changing.
import { query } from '../../db.js';
import { addDays, cutoffInstantFor, istDate } from '../../domain/time.js';
import { computeOrdersForDate, isLockedInDb } from '../orders.js';
import { getSettings } from '../settings.js';

const NO_ROUTE = 'No route';

export async function getDemand(date, now = new Date()) {
  const settings = await getSettings();
  const locked = await isLockedInDb({ query }, date);
  const products = Object.fromEntries((await query('SELECT * FROM products')).rows.map((p) => [p.id, p]));
  const routes = Object.fromEntries((await query('SELECT id, name FROM routes')).rows.map((r) => [r.id, r.name]));

  // One flat list of { product_id, quantity, customer_id, route } lines, from either source.
  let lines;
  let skipped;
  if (locked) {
    lines = (await query(
      `SELECT i.product_id, i.quantity, d.customer_id, d.route_id
         FROM delivery_items i JOIN deliveries d ON d.id = i.delivery_id
        WHERE d.delivery_date = $1 AND d.status <> 'skipped'`,
      [date],
    )).rows;
    skipped = (await query(
      `SELECT coalesce(failure_reason, 'skip') AS reason, count(*)::int AS n
         FROM deliveries WHERE delivery_date = $1 AND status = 'skipped' GROUP BY 1`,
      [date],
    )).rows;
  } else {
    const stops = await computeOrdersForDate({ query }, date);
    lines = stops.filter((s) => s.status === 'pending').flatMap((s) => s.lines.map((l) => ({
      product_id: l.product_id, quantity: l.quantity, customer_id: s.customer.user_id, route_id: s.customer.route_id,
    })));
    const counts = {};
    for (const s of stops.filter((x) => x.status === 'skipped')) counts[s.skip_reason] = (counts[s.skip_reason] || 0) + 1;
    skipped = Object.entries(counts).map(([reason, n]) => ({ reason, n }));
  }

  const byProduct = {};
  for (const l of lines) {
    const p = products[l.product_id];
    const row = (byProduct[l.product_id] ||= {
      product_id: l.product_id, name: p.name, unit_label: p.unit_label, category: p.category,
      quantity: 0, customers: new Set(), by_route: {},
    });
    row.quantity += l.quantity;
    row.customers.add(l.customer_id);
    const route = routes[l.route_id] || NO_ROUTE;
    row.by_route[route] = (row.by_route[route] || 0) + l.quantity;
  }
  const rows = Object.values(byProduct)
    .map((r) => ({ ...r, customers: r.customers.size }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name) || a.unit_label.localeCompare(b.unit_label));

  return {
    date,
    locked,
    cutoff_at: cutoffInstantFor(date, settings).toISOString(),
    server_now: now.toISOString(),
    routes: [...new Set(rows.flatMap((r) => Object.keys(r.by_route)))].sort(),
    products: rows,
    stops: new Set(lines.map((l) => l.customer_id)).size,
    skipped: Object.fromEntries(skipped.map((s) => [s.reason, s.n])),
  };
}

export const defaultDemandDate = (now) => addDays(istDate(now), 1);

// Packing sheet as CSV: one row per product, a column per route, and the total.
export function demandCsv(demand) {
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const header = ['Product', 'Unit', 'Category', ...demand.routes, 'Total', 'Customers'];
  const body = demand.products.map((p) => [
    p.name, p.unit_label, p.category, ...demand.routes.map((r) => p.by_route[r] || 0), p.quantity, p.customers,
  ]);
  const status = demand.locked ? 'Locked (final)' : 'Live preview (can still change until the cutoff)';
  return [
    [`Worli Dairy demand for ${demand.date}`, status].map(cell).join(','),
    header.map(cell).join(','),
    ...body.map((row) => row.map(cell).join(',')),
  ].join('\n') + '\n';
}
