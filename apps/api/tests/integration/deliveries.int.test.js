// Rider actions: never charge twice, enforce the 7 AM lockout on the server, accept honest late syncs.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { hasDb, resetDb, closeDb, basicWorld, createRider, deliveryFor, walletEntries, balance } from './helpers.js';
import { query } from '../../src/db.js';
import { ensureLocked, finalizeLockout } from '../../src/services/orders.js';
import { applyRiderAction, applyRiderActions } from '../../src/services/deliveries.js';
import { atIst } from '../../src/domain/time.js';

const D = '2026-12-09';

describe.skipIf(!hasDb)('rider actions', () => {
  let w;
  let delivery;

  beforeEach(async () => {
    await resetDb();
    w = await basicWorld({ balancePaise: 50000 });
    await ensureLocked(D, atIst('2026-12-08', '20:00'));
    delivery = await deliveryFor(w.customer.id, D);
  });
  afterAll(async () => { if (hasDb) await closeDb(); });

  const delivered = (over = {}) => ({
    client_action_id: randomUUID(),
    delivery_id: delivery.id,
    type: 'mark_delivered',
    payload: { lat: 12.97, lng: 77.64, bottles_collected: 1 },
    ...over,
  });

  it('marking Delivered charges the wallet once and records proof', async () => {
    const r = await applyRiderAction(w.rider.id, delivered(), atIst(D, '06:30'));
    expect(r).toMatchObject({ result: 'applied', delivery: { status: 'delivered' } });

    const entries = await walletEntries(w.customer.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ type: 'delivery_charge', amount_paise: -6000, balance_after_paise: 44000 });
    expect(await deliveryFor(w.customer.id, D)).toMatchObject({ proof_lat: 12.97, bottles_collected: 1 });
    // 2 returnable bottles delivered, 1 collected
    const c = (await query('SELECT empty_bottles_due FROM customers WHERE user_id = $1', [w.customer.id])).rows[0];
    expect(c.empty_bottles_due).toBe(1);
  });

  it('syncing the same offline action twice never charges twice', async () => {
    const action = delivered();
    await applyRiderAction(w.rider.id, action, atIst(D, '06:30'));
    const again = await applyRiderAction(w.rider.id, action, atIst(D, '06:31'));

    expect(again).toMatchObject({ result: 'applied', duplicate: true });
    expect(await walletEntries(w.customer.id)).toHaveLength(1);
    expect(await balance(w.customer.id)).toBe(44000);
  });

  it('the same action sent 5 times at once is applied exactly once', async () => {
    const action = delivered();
    await Promise.all(Array.from({ length: 5 }, () => applyRiderAction(w.rider.id, action, atIst(D, '06:30'))));
    expect(await walletEntries(w.customer.id)).toHaveLength(1);
  });

  it('a second, different Delivered tap on the same stop does not charge again', async () => {
    await applyRiderAction(w.rider.id, delivered(), atIst(D, '06:30'));
    const second = await applyRiderAction(w.rider.id, delivered(), atIst(D, '06:32'));
    expect(second).toMatchObject({ result: 'rejected', reason: 'already_final' });
    expect(await walletEntries(w.customer.id)).toHaveLength(1);
  });

  it('two different taps racing on one stop still charge once', async () => {
    await Promise.all([
      applyRiderAction(w.rider.id, delivered(), atIst(D, '06:30')),
      applyRiderAction(w.rider.id, delivered(), atIst(D, '06:30')),
      applyRiderAction(w.rider.id, delivered(), atIst(D, '06:30')),
    ]);
    expect(await walletEntries(w.customer.id)).toHaveLength(1);
  });

  it('after 7:00 the server refuses Delivered, whatever the phone clock says', async () => {
    const r = await applyRiderAction(
      w.rider.id,
      delivered({ client_recorded_at: atIst(D, '06:10').toISOString() }), // phone clock wound back
      atIst(D, '07:05'),
    );
    expect(r).toMatchObject({ result: 'rejected', reason: 'missed_delivery_window' });
    expect(await walletEntries(w.customer.id)).toHaveLength(0);
  });

  it('an offline Delivered at 6:55 synced at 7:20 is accepted (even after the lockout closed the stop)', async () => {
    await finalizeLockout(D, atIst(D, '07:00'));
    expect((await deliveryFor(w.customer.id, D)).status).toBe('not_delivered');

    const r = await applyRiderAction(
      w.rider.id,
      delivered({ client_elapsed_ms: 25 * 60 * 1000 }), // tapped 25 minutes before this sync
      atIst(D, '07:20'),
    );
    expect(r).toMatchObject({ result: 'applied', delivery: { status: 'delivered' } });
    expect(await walletEntries(w.customer.id)).toHaveLength(1);
  });

  it('an offline action synced after the grace window is rejected', async () => {
    const r = await applyRiderAction(w.rider.id, delivered({ client_elapsed_ms: 3 * 60 * 60 * 1000 }), atIst(D, '09:30'));
    expect(r).toMatchObject({ result: 'rejected', reason: 'sync_too_late' });
  });

  it('Not delivered needs a valid reason and does not charge', async () => {
    const noReason = await applyRiderAction(w.rider.id, { ...delivered(), type: 'mark_not_delivered', payload: {} }, atIst(D, '06:30'));
    expect(noReason).toMatchObject({ result: 'rejected', reason: 'reason_required' });

    const r = await applyRiderAction(
      w.rider.id,
      { ...delivered(), type: 'mark_not_delivered', payload: { reason: 'gate_locked' } },
      atIst(D, '06:31'),
    );
    expect(r).toMatchObject({ result: 'applied', delivery: { status: 'not_delivered', failure_reason: 'gate_locked' } });
    expect(await walletEntries(w.customer.id)).toHaveLength(0);
  });

  it("a rider cannot act on another rider's stop", async () => {
    const other = await createRider('Other Rider');
    const r = await applyRiderAction(other.id, delivered(), atIst(D, '06:30'));
    expect(r).toMatchObject({ result: 'rejected', reason: 'not_your_stop' });
  });

  it('a batch is applied in order and each result is reported', async () => {
    const results = await applyRiderActions(w.rider.id, [delivered(), delivered()], atIst(D, '06:30'));
    expect(results.map((r) => r.result)).toEqual(['applied', 'rejected']);
  });

  it('reaching a 7-day streak pays the milestone reward exactly once', async () => {
    const m = (await query(
      `INSERT INTO milestones (code, name, streak_days, reward_type, reward_paise)
       VALUES ('streak_7', '7-Day Streak', 7, 'wallet_credit', 2000) RETURNING *`,
    )).rows[0];
    // Six earlier delivered days.
    for (let day = 3; day <= 8; day += 1) {
      await query(
        `INSERT INTO deliveries (delivery_date, customer_id, route_id, rider_id, status) VALUES ($1, $2, $3, $4, 'delivered')`,
        [`2026-12-0${day}`, w.customer.id, w.route.id, w.rider.id],
      );
    }
    await applyRiderAction(w.rider.id, delivered(), atIst(D, '06:30'));

    const rewards = (await walletEntries(w.customer.id)).filter((e) => e.type === 'milestone_reward');
    expect(rewards).toHaveLength(1);
    expect(rewards[0]).toMatchObject({ amount_paise: 2000, milestone_id: m.id });
    const c = (await query('SELECT current_streak FROM customers WHERE user_id = $1', [w.customer.id])).rows[0];
    expect(c.current_streak).toBe(7);
  });
});
