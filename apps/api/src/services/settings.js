// The single row of admin-configurable settings (cutoff, lockout, etc.).
import { query } from '../db.js';

export async function getSettings(db = { query }) {
  const { rows } = await db.query('SELECT * FROM app_settings WHERE id = 1');
  return rows[0];
}
