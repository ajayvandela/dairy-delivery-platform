// Shared setup for integration tests: a fresh schema per test and small data factories.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, query } from '../../src/db.js';

export const hasDb = Boolean(process.env.TEST_DATABASE_URL);

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../../../supabase/migrations');

// Drops everything and re-applies the real Supabase migrations.
export async function resetDb() {
  await query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  // Supabase has a storage schema; locally we stub the one table the migration touches.
  await query(`
    CREATE SCHEMA IF NOT EXISTS storage;
    DROP TABLE IF EXISTS storage.buckets;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  `);
  for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    await query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
}

export async function closeDb() {
  await pool.end();
}

export async function createProduct(over = {}) {
  const p = { name: 'Cow Milk', category: 'milk', unit_label: '500 ml', price_paise: 3000, is_returnable_bottle: true, ...over };
  const { rows } = await query(
    `INSERT INTO products (name, category, unit_label, price_paise, is_returnable_bottle)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [p.name, p.category, p.unit_label, p.price_paise, p.is_returnable_bottle],
  );
  return rows[0];
}

let phoneCounter = 9000000000;

export async function createRider(name = 'Ravi Rider') {
  const { rows } = await query(
    `INSERT INTO users (role, name, phone) VALUES ('rider', $1, $2) RETURNING *`,
    [name, String(phoneCounter++)],
  );
  return rows[0];
}

export async function createRoute(riderId, name = `Route ${phoneCounter}`) {
  const { rows } = await query('INSERT INTO routes (name, rider_id) VALUES ($1, $2) RETURNING *', [name, riderId]);
  return rows[0];
}

export async function createCustomer({ name = 'Asha', balancePaise = 50000, routeId = null, sequence = 1 } = {}) {
  const user = (await query(
    `INSERT INTO users (role, name, phone) VALUES ('consumer', $1, $2) RETURNING *`,
    [name, String(phoneCounter++)],
  )).rows[0];
  await query(
    `INSERT INTO customers (user_id, address_line, area, route_id, route_sequence, wallet_balance_paise, lat, lng)
     VALUES ($1, '12 MG Road', 'Indiranagar', $2, $3, $4, 12.97, 77.64)`,
    [user.id, routeId, sequence, balancePaise],
  );
  return user;
}

export async function createSubscription(customerId, productId, over = {}) {
  const s = { quantity: 2, frequency: 'daily', weekdays: null, start_date: '2026-12-01', ...over };
  const { rows } = await query(
    `INSERT INTO subscriptions (customer_id, product_id, quantity, frequency, weekdays, start_date)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [customerId, productId, s.quantity, s.frequency, s.weekdays, s.start_date],
  );
  return rows[0];
}

export async function walletEntries(customerId) {
  return (await query('SELECT * FROM wallet_transactions WHERE customer_id = $1 ORDER BY created_at', [customerId])).rows;
}

export async function balance(customerId) {
  return (await query('SELECT wallet_balance_paise FROM customers WHERE user_id = $1', [customerId])).rows[0].wallet_balance_paise;
}

export async function deliveryFor(customerId, date) {
  return (await query('SELECT * FROM deliveries WHERE customer_id = $1 AND delivery_date = $2', [customerId, date])).rows[0];
}

// A small world used by most tests: one rider on one route, milk and curd, one subscriber.
export async function basicWorld({ balancePaise = 50000 } = {}) {
  const milk = await createProduct();
  const curd = await createProduct({ name: 'Curd', category: 'curd', unit_label: '400 g', price_paise: 4000, is_returnable_bottle: false });
  const rider = await createRider();
  const route = await createRoute(rider.id, 'Indiranagar AM');
  const customer = await createCustomer({ balancePaise, routeId: route.id });
  const subscription = await createSubscription(customer.id, milk.id);
  return { milk, curd, rider, route, customer, subscription };
}
