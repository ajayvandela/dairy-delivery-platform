// One source of truth: what the rider, the demand sheet and the lock all see for a date.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { hasDb, resetDb, closeDb, basicWorld, createCustomer, deliveryFor, walletEntries } from './helpers.js';
import { query } from '../../src/db.js';
import { computeOrdersForDate, ensureLocked, finalizeLockout } from '../../src/services/orders.js';
import { addDays, atIst } from '../../src/domain/time.js';

const D = '2026-12-09';
const beforeCutoff = atIst('2026-12-08', '19:59');
const atCutoff = atIst('2026-12-08', '20:00');

describe.skipIf(!hasDb)('orders for a date', () => {
  let w;
  beforeEach(async () => {
    await resetDb();
    w = await basicWorld();
  });
  afterAll(async () => { if (hasDb) await closeDb(); });

  it('before the cutoff, a skip removes the stop from the live orders immediately', async () => {
    let stops = await computeOrdersForDate({ query }, D);
    expect(stops.filter((s) => s.status === 'pending')).toHaveLength(1);
    expect(stops[0].payable_paise).toBe(6000);

    await query('INSERT INTO delivery_skips (customer_id, skip_date) VALUES ($1, $2)', [w.customer.id, D]);
    stops = await computeOrdersForDate({ query }, D);
    expect(stops.filter((s) => s.status === 'pending')).toHaveLength(0);
    expect(stops[0]).toMatchObject({ status: 'skipped', skip_reason: 'skip' });
  });

  it('a vacation covering the date skips it', async () => {
    await query('INSERT INTO vacation_pauses (customer_id, start_date, end_date) VALUES ($1, $2, $3)', [w.customer.id, '2026-12-08', '2026-12-10']);
    const [stop] = await computeOrdersForDate({ query }, D);
    expect(stop).toMatchObject({ status: 'skipped', skip_reason: 'vacation' });
  });

  it('does not lock before the cutoff', async () => {
    expect(await ensureLocked(D, beforeCutoff)).toEqual({ locked: false, created: false });
    expect(await deliveryFor(w.customer.id, D)).toBeUndefined();
  });

  it('locks at the cutoff: writes the delivery and its priced items', async () => {
    const r = await ensureLocked(D, atCutoff);
    expect(r).toMatchObject({ locked: true, created: true });

    const d = await deliveryFor(w.customer.id, D);
    expect(d).toMatchObject({ status: 'pending', rider_id: w.rider.id, payable_paise: 6000 });
    const items = (await query('SELECT * FROM delivery_items WHERE delivery_id = $1', [d.id])).rows;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ quantity: 2, unit_price_paise: 3000, line_total_paise: 6000 });
    // Locking never charges: charges happen on Delivered.
    expect(await walletEntries(w.customer.id)).toHaveLength(0);
  });

  it('locking is idempotent, even when many requests race to lock', async () => {
    await Promise.all(Array.from({ length: 5 }, () => ensureLocked(D, atCutoff)));
    await ensureLocked(D, atCutoff);
    const { rows } = await query('SELECT count(*) AS n FROM deliveries WHERE delivery_date = $1', [D]);
    expect(rows[0].n).toBe(1);
  });

  it('a customer who cannot pay is skipped with insufficient_balance and notified', async () => {
    const poor = await createCustomer({ name: 'Low Balance', balancePaise: 1000, routeId: w.route.id, sequence: 2 });
    await query(
      `INSERT INTO subscriptions (customer_id, product_id, quantity, frequency, start_date) VALUES ($1, $2, 1, 'daily', '2026-12-01')`,
      [poor.id, w.milk.id],
    );
    await ensureLocked(D, atCutoff);

    expect(await deliveryFor(poor.id, D)).toMatchObject({ status: 'skipped', failure_reason: 'insufficient_balance', payable_paise: 0 });
    const notes = (await query('SELECT type FROM notifications WHERE user_id = $1', [poor.id])).rows;
    expect(notes.map((n) => n.type)).toContain('low_balance_skip');
  });

  it('money promised to an earlier undelivered day counts against the balance', async () => {
    // Balance ₹100 covers one ₹60 day but not two.
    await query('UPDATE customers SET wallet_balance_paise = 10000 WHERE user_id = $1', [w.customer.id]);
    await ensureLocked('2026-12-08', atIst('2026-12-07', '20:00'));
    const [stop] = await computeOrdersForDate({ query }, D);
    expect(stop.failure_reason).toBe('insufficient_balance');
  });

  it('at the lockout, open stops become missed_delivery_window and nobody is charged', async () => {
    await ensureLocked(D, atCutoff);
    expect(await finalizeLockout(D, atIst(D, '06:59'))).toEqual({ finalized: 0 });
    expect(await finalizeLockout(D, atIst(D, '07:00'))).toEqual({ finalized: 1 });

    expect(await deliveryFor(w.customer.id, D)).toMatchObject({ status: 'not_delivered', failure_reason: 'missed_delivery_window' });
    expect(await walletEntries(w.customer.id)).toHaveLength(0);
  });

  it('a day the server slept through is closed on the next sync, even before today\'s lockout', async () => {
    await ensureLocked(D, atCutoff);
    // No request or tick at all on D; the next one arrives the following morning at 06:00.
    const nextMorning = atIst(addDays(D, 1), '06:00');
    expect(await finalizeLockout(addDays(D, 1), nextMorning)).toEqual({ finalized: 1 });
    expect(await deliveryFor(w.customer.id, D)).toMatchObject({ status: 'not_delivered', failure_reason: 'missed_delivery_window' });
    const note = (await query('SELECT title FROM notifications WHERE user_id = $1', [w.customer.id])).rows[0];
    expect(note.title).toMatch(/^We missed your delivery on /);
  });
});
