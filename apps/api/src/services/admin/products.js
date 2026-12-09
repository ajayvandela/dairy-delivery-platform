// Products: add, edit, price, active / inactive.
// A price change applies to orders not yet locked; locked days keep the price they were
// locked at. An inactive product is no longer sold and drops out of every unlocked order
// (subscriptions to it are kept, so switching it back on resumes them).
import { query } from '../../db.js';
import { conflict, notFound } from '../../errors.js';

export async function listProducts() {
  return (await query(
    `SELECT p.*,
            (SELECT count(*)::int FROM subscriptions s WHERE s.product_id = p.id AND s.status = 'active') AS active_subscriptions
       FROM products p ORDER BY p.sort_order, p.category, p.name`,
  )).rows;
}

const FIELDS = ['name', 'category', 'unit_label', 'price_paise', 'description', 'is_returnable_bottle', 'is_active', 'sort_order'];

export async function createProduct(input) {
  try {
    const cols = FIELDS.filter((f) => input[f] !== undefined);
    const { rows } = await query(
      `INSERT INTO products (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
      cols.map((c) => input[c]),
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') throw conflict('duplicate_product', 'A product with this name and unit already exists');
    throw err;
  }
}

export async function updateProduct(id, input) {
  const cols = FIELDS.filter((f) => input[f] !== undefined);
  if (cols.length === 0) return (await query('SELECT * FROM products WHERE id = $1', [id])).rows[0];
  try {
    const { rows } = await query(
      `UPDATE products SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`,
      [id, ...cols.map((c) => input[c])],
    );
    if (!rows[0]) throw notFound('Product not found');
    return rows[0];
  } catch (err) {
    if (err.code === '23505') throw conflict('duplicate_product', 'A product with this name and unit already exists');
    throw err;
  }
}
