// Postgres access. We use plain SQL through `pg` because wallet and delivery changes
// need real transactions (BEGIN ... COMMIT), which the Supabase JS client cannot do.
import pg from 'pg';
import { config } from './config.js';

// Return DATE columns as 'YYYY-MM-DD' strings. As JS Dates they would shift with time zones.
pg.types.setTypeParser(1082, (value) => value);
// Return BIGINT (int8, used for paise and counts) as JS numbers. Our values stay far below 2^53.
pg.types.setTypeParser(20, (value) => Number(value));

function buildPoolConfig(connectionString) {
  const url = new URL(connectionString);
  const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
  // Supabase needs SSL. We set it ourselves, so drop any sslmode in the URL to avoid conflicts.
  url.searchParams.delete('sslmode');
  return {
    connectionString: url.toString(),
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5,
  };
}

export const pool = new pg.Pool(buildPoolConfig(config.DATABASE_URL));

export function query(text, params) {
  return pool.query(text, params);
}

// Runs fn(client) inside one transaction. Throwing anywhere rolls everything back.
export async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
