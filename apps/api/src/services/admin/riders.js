// Riders and routes: add riders, create routes, give a route to a rider, and set which
// customers are on a route and in what order.
//
// Today's and tomorrow's stops may already be locked (stored with the rider and route at the
// cutoff). When the admin reassigns a route or a customer, open stops from today on are moved
// too, so a stand-in rider sees them at once (e.g. a rider calls in sick at 5 AM).
import { query, withTx } from '../../db.js';
import { istDate } from '../../domain/time.js';
import { badRequest, conflict, notFound } from '../../errors.js';

export async function listRiders() {
  return (await query(
    `SELECT u.id, u.name, u.phone, u.is_active, u.created_at,
            coalesce(json_agg(json_build_object('id', r.id, 'name', r.name) ORDER BY r.name)
                     FILTER (WHERE r.id IS NOT NULL), '[]') AS routes
       FROM users u LEFT JOIN routes r ON r.rider_id = u.id AND r.is_active
      WHERE u.role = 'rider'
      GROUP BY u.id ORDER BY u.name`,
  )).rows;
}

export async function createRider({ name, phone }) {
  try {
    return (await query(
      `INSERT INTO users (role, name, phone) VALUES ('rider', $1, $2) RETURNING id, name, phone, is_active`,
      [name, phone],
    )).rows[0];
  } catch (err) {
    if (err.code === '23505') throw conflict('phone_taken', 'Someone already signs in with this phone number');
    throw err;
  }
}

export async function updateRider(id, { name, is_active: isActive }) {
  const { rows } = await query(
    `UPDATE users SET name = coalesce($2, name), is_active = coalesce($3, is_active)
      WHERE id = $1 AND role = 'rider' RETURNING id, name, phone, is_active`,
    [id, name ?? null, isActive ?? null],
  );
  if (!rows[0]) throw notFound('Rider not found');
  return rows[0];
}

export async function listRoutes() {
  const routes = (await query(
    `SELECT r.*, u.name AS rider_name FROM routes r LEFT JOIN users u ON u.id = r.rider_id ORDER BY r.name`,
  )).rows;
  const stops = (await query(
    `SELECT c.user_id AS id, u.name, c.area, c.address_line, c.route_id, c.route_sequence
       FROM customers c JOIN users u ON u.id = c.user_id
      WHERE u.is_active ORDER BY c.route_sequence NULLS LAST, u.name`,
  )).rows;
  return {
    routes: routes.map((r) => ({ ...r, customers: stops.filter((s) => s.route_id === r.id) })),
    unassigned: stops.filter((s) => !s.route_id),
  };
}

async function riderExists(client, riderId) {
  if (!riderId) return;
  const r = await client.query("SELECT 1 FROM users WHERE id = $1 AND role = 'rider'", [riderId]);
  if (r.rowCount === 0) throw badRequest('That rider does not exist');
}

// Moves open stops (today onwards) to match the customers' current route and rider.
async function moveOpenStops(client, customerIds, now) {
  if (customerIds.length === 0) return 0;
  const { rowCount } = await client.query(
    `UPDATE deliveries d
        SET route_id = c.route_id, rider_id = r.rider_id, route_sequence = c.route_sequence
       FROM customers c LEFT JOIN routes r ON r.id = c.route_id
      WHERE d.customer_id = c.user_id AND c.user_id = ANY($1)
        AND d.status = 'pending' AND d.delivery_date >= $2`,
    [customerIds, istDate(now)],
  );
  return rowCount;
}

export async function createRoute({ name, rider_id: riderId = null, hub_name: hub = 'Main Hub' }) {
  return withTx(async (client) => {
    await riderExists(client, riderId);
    try {
      return (await client.query('INSERT INTO routes (name, rider_id, hub_name) VALUES ($1, $2, $3) RETURNING *', [name, riderId, hub])).rows[0];
    } catch (err) {
      if (err.code === '23505') throw conflict('route_exists', 'A route with this name already exists');
      throw err;
    }
  });
}

export async function updateRoute(id, input, now = new Date()) {
  return withTx(async (client) => {
    if (input.rider_id !== undefined) await riderExists(client, input.rider_id);
    const cols = ['name', 'rider_id', 'hub_name', 'is_active'].filter((c) => input[c] !== undefined);
    const route = cols.length
      ? (await client.query(
        `UPDATE routes SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
        [id, ...cols.map((c) => input[c])],
      )).rows[0]
      : (await client.query('SELECT * FROM routes WHERE id = $1', [id])).rows[0];
    if (!route) throw notFound('Route not found');

    let movedStops = 0;
    if (input.rider_id !== undefined) {
      const customers = (await client.query('SELECT user_id FROM customers WHERE route_id = $1', [id])).rows.map((r) => r.user_id);
      movedStops = await moveOpenStops(client, customers, now);
    }
    return { route, moved_stops: movedStops };
  });
}

// Sets the route's customers, in delivery order. Customers left out are taken off the route.
export async function setRouteStops(routeId, customerIds, now = new Date()) {
  if (new Set(customerIds).size !== customerIds.length) throw badRequest('A customer appears twice in the list');
  return withTx(async (client) => {
    const route = (await client.query('SELECT id FROM routes WHERE id = $1 FOR UPDATE', [routeId])).rows[0];
    if (!route) throw notFound('Route not found');

    const before = (await client.query('SELECT user_id FROM customers WHERE route_id = $1', [routeId])).rows.map((r) => r.user_id);
    const removed = before.filter((id) => !customerIds.includes(id));
    if (removed.length) {
      await client.query('UPDATE customers SET route_id = NULL, route_sequence = NULL WHERE user_id = ANY($1)', [removed]);
    }
    for (const [i, customerId] of customerIds.entries()) {
      const r = await client.query('UPDATE customers SET route_id = $2, route_sequence = $3 WHERE user_id = $1', [customerId, routeId, i + 1]);
      if (r.rowCount === 0) throw badRequest('One of the customers does not exist');
    }
    const movedStops = await moveOpenStops(client, [...new Set([...before, ...customerIds])], now);
    return { customers: customerIds.length, removed: removed.length, moved_stops: movedStops };
  });
}
