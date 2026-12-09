// Rider HTTP API: the route a rider sees, and offline batches synced through /rider/sync.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  hasDb, resetDb, closeDb, basicWorld, createCustomer, createRider, createRoute, createSubscription, deliveryFor, walletEntries,
} from './helpers.js';
import { query } from '../../src/db.js';
import { createApp } from '../../src/app.js';
import { signToken } from '../../src/middleware/auth.js';
import { atIst } from '../../src/domain/time.js';

const app = createApp();
const TODAY = '2026-12-09';
const TOMORROW = '2026-12-10';

describe.skipIf(!hasDb)('rider API', () => {
  let w;
  let auth;
  const api = (method, path, at) => request(app)[method](path).set('Authorization', auth).set('X-Test-Now', at.toISOString());

  beforeEach(async () => {
    await resetDb();
    w = await basicWorld({ balancePaise: 50000 });
    auth = `Bearer ${signToken({ id: w.rider.id, role: 'rider' })}`;
  });
  afterAll(async () => { if (hasDb) await closeDb(); });

  describe('GET /rider/route', () => {
    it("today's route lists the locked stops with items, load summary and lockout time", async () => {
      const res = await api('get', '/rider/route?day=today', atIst(TODAY, '05:30'));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        date: TODAY, locked: true, past_lockout: false,
        lockout_at: atIst(TODAY, '07:00').toISOString(),
        counts: { total: 1, pending: 1, delivered: 0 },
        load: { items: [{ name: 'Cow Milk', quantity: 2 }] },
      });
      expect(res.body.stops[0]).toMatchObject({ status: 'pending', customer: { name: 'Asha' }, items: [{ name: 'Cow Milk', quantity: 2, returnable: true }] });
      expect(res.body.stops[0].id).toBeTruthy();
    });

    it("tomorrow before 8 PM is a live preview: a customer's skip drops off at once", async () => {
      const second = await createCustomer({ name: 'Bala', routeId: w.route.id, sequence: 2 });
      await createSubscription(second.id, w.milk.id, { quantity: 1 });
      const at = atIst(TODAY, '19:00');

      let res = await api('get', '/rider/route?day=tomorrow', at);
      expect(res.body).toMatchObject({ date: TOMORROW, locked: false, counts: { total: 2 } });
      expect(res.body.stops.every((s) => s.id === null)).toBe(true); // preview stops cannot be marked
      expect(res.body.load.items).toEqual([expect.objectContaining({ name: 'Cow Milk', quantity: 3 })]);

      await query('INSERT INTO delivery_skips (customer_id, skip_date) VALUES ($1, $2)', [second.id, TOMORROW]);
      res = await api('get', '/rider/route?day=tomorrow', at);
      expect(res.body.counts).toMatchObject({ total: 1, skipped: 1 });
      expect(res.body.load.items[0].quantity).toBe(2);
    });

    it('tomorrow after 8 PM is locked and has real stop ids', async () => {
      const res = await api('get', '/rider/route?day=tomorrow', atIst(TODAY, '20:10'));
      expect(res.body).toMatchObject({ date: TOMORROW, locked: true, counts: { total: 1 } });
      expect(res.body.stops[0].id).toBeTruthy();
    });

    it("a rider only sees their own route's stops", async () => {
      const other = await createRider('Suresh');
      const route = await createRoute(other.id, 'Koramangala AM');
      const c = await createCustomer({ name: 'Kiran', routeId: route.id });
      await createSubscription(c.id, w.milk.id);

      const res = await api('get', '/rider/route?day=today', atIst(TODAY, '05:30'));
      expect(res.body.stops.map((s) => s.customer.name)).toEqual(['Asha']);
    });

    it('consumers cannot open the rider route', async () => {
      auth = `Bearer ${signToken({ id: w.customer.id, role: 'consumer' })}`;
      const res = await api('get', '/rider/route', atIst(TODAY, '05:30'));
      expect(res.status).toBe(403);
    });
  });

  describe('POST /rider/sync', () => {
    async function todaysStopId() {
      await api('get', '/rider/route?day=today', atIst(TODAY, '05:00')); // locks today
      return (await deliveryFor(w.customer.id, TODAY)).id;
    }

    it('applies a batch and reports one result per action; re-sending it changes nothing', async () => {
      const id = await todaysStopId();
      const body = {
        client_sent_at: atIst(TODAY, '06:40').toISOString(),
        actions: [{ client_action_id: randomUUID(), delivery_id: id, type: 'mark_delivered', payload: { lat: 12.97, lng: 77.64 }, client_elapsed_ms: 60000 }],
      };

      const first = await api('post', '/rider/sync', atIst(TODAY, '06:40')).send(body);
      expect(first.status).toBe(200);
      expect(first.body.results).toEqual([expect.objectContaining({ result: 'applied', delivery: { status: 'delivered', failure_reason: null } })]);

      const again = await api('post', '/rider/sync', atIst(TODAY, '06:45')).send(body);
      expect(again.body.results[0]).toMatchObject({ result: 'applied', duplicate: true });
      expect(await walletEntries(w.customer.id)).toHaveLength(1);
    });

    it('a malformed action is rejected alone; the rest of the batch still applies', async () => {
      const id = await todaysStopId();
      const res = await api('post', '/rider/sync', atIst(TODAY, '06:40')).send({
        actions: [
          { client_action_id: 'not-a-uuid', delivery_id: id, type: 'mark_delivered' },
          { client_action_id: randomUUID(), delivery_id: id, type: 'mark_delivered' },
        ],
      });
      expect(res.status).toBe(200);
      expect(res.body.results.map((r) => r.result)).toEqual(['rejected', 'applied']);
      expect(res.body.results[0].reason).toBe('invalid_action');
    });

    it('offline at 6:50, synced at 7:30: accepted using the elapsed time, not the phone clock', async () => {
      const id = await todaysStopId();
      const res = await api('post', '/rider/sync', atIst(TODAY, '07:30')).send({
        // The phone clock claims 05:00 at the tap, but the monotonic clock says 40 minutes ago.
        client_sent_at: atIst(TODAY, '07:30').toISOString(),
        actions: [{
          client_action_id: randomUUID(), delivery_id: id, type: 'mark_delivered',
          client_recorded_at: atIst(TODAY, '05:00').toISOString(), client_elapsed_ms: 40 * 60 * 1000,
        }],
      });
      expect(res.body.results[0]).toMatchObject({ result: 'applied' });
      expect((await deliveryFor(w.customer.id, TODAY)).delivered_at.toISOString()).toBe(atIst(TODAY, '06:50').toISOString());
    });

    it('a tap made after 7:00 is refused even if the phone clock was wound back', async () => {
      const id = await todaysStopId();
      const res = await api('post', '/rider/sync', atIst(TODAY, '07:20')).send({
        client_sent_at: atIst(TODAY, '06:20').toISOString(), // phone clock is 1 hour behind
        actions: [{
          client_action_id: randomUUID(), delivery_id: id, type: 'mark_delivered',
          client_recorded_at: atIst(TODAY, '06:15').toISOString(), // really 07:15
        }],
      });
      expect(res.body.results[0]).toMatchObject({ result: 'rejected', reason: 'missed_delivery_window' });
      expect(await walletEntries(w.customer.id)).toHaveLength(0);
    });

    it('rejects a body that is not a batch', async () => {
      const res = await api('post', '/rider/sync', atIst(TODAY, '06:00')).send({ actions: 'nope' });
      expect(res.status).toBe(400);
    });
  });

  describe('moving the lockout later', () => {
    it('reopens stops auto-closed as missed, but not ones the rider marked', async () => {
      const second = await createCustomer({ name: 'Bala', routeId: w.route.id, sequence: 2 });
      await createSubscription(second.id, w.milk.id, { quantity: 1 });
      await api('get', '/rider/route?day=today', atIst(TODAY, '05:00'));
      const failed = await deliveryFor(second.id, TODAY);
      await api('post', '/rider/sync', atIst(TODAY, '06:30')).send({
        actions: [{ client_action_id: randomUUID(), delivery_id: failed.id, type: 'mark_not_delivered', payload: { reason: 'gate_locked' } }],
      });

      // 07:10: Asha's open stop is closed as missed.
      let res = await api('get', '/rider/route?day=today', atIst(TODAY, '07:10'));
      expect(res.body.counts).toMatchObject({ pending: 0, not_delivered: 2 });

      // The admin moves the lockout to 09:00. Asha's stop is open again; Bala's stays as marked.
      await query("UPDATE app_settings SET rider_lockout_time = '09:00' WHERE id = 1");
      res = await api('get', '/rider/route?day=today', atIst(TODAY, '07:15'));
      expect(res.body.counts).toMatchObject({ pending: 1, not_delivered: 1 });
      expect(res.body.stops.find((s) => s.customer.name === 'Bala')).toMatchObject({ failure_reason: 'gate_locked' });
      expect(res.body.lockout_at).toBe(atIst(TODAY, '09:00').toISOString());
    });
  });
});
