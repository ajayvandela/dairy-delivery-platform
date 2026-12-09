// Admin API: demand sheet (one source of truth), products, wallet adjustments, routes,
// today's status, offers and settings.
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  hasDb, resetDb, closeDb, basicWorld, createCustomer, createRider, createSubscription, deliveryFor, walletEntries, balance,
} from './helpers.js';
import { query } from '../../src/db.js';
import { createApp } from '../../src/app.js';
import { signToken } from '../../src/middleware/auth.js';
import { atIst } from '../../src/domain/time.js';

const app = createApp();
const TODAY = '2026-12-08';
const TOMORROW = '2026-12-09';
const EVENING = atIst(TODAY, '19:00');
const AFTER_CUTOFF = atIst(TODAY, '20:05');

describe.skipIf(!hasDb)('admin API', () => {
  let w;
  let admin;
  const as = (token) => (method, path, at = EVENING) =>
    request(app)[method](path).set('Authorization', `Bearer ${token}`).set('X-Test-Now', at.toISOString());
  let api;
  let consumer;

  beforeEach(async () => {
    await resetDb();
    w = await basicWorld({ balancePaise: 50000 });
    admin = (await query(
      "INSERT INTO users (role, name, email) VALUES ('admin', 'Admin', 'admin@test.local') RETURNING *",
    )).rows[0];
    api = as(signToken(admin));
    consumer = as(signToken({ id: w.customer.id, role: 'consumer' }));
  });
  afterAll(async () => { if (hasDb) await closeDb(); });

  it('only admins can use it', async () => {
    expect((await consumer('get', '/admin/dashboard')).status).toBe(403);
  });

  describe('demand sheet', () => {
    it("before 8 PM it is live: a customer's skip leaves it at once", async () => {
      let res = await api('get', '/admin/demand');
      expect(res.body).toMatchObject({ date: TOMORROW, locked: false, stops: 1 });
      expect(res.body.products).toEqual([expect.objectContaining({ name: 'Cow Milk', quantity: 2, by_route: { 'Indiranagar AM': 2 } })]);

      expect((await consumer('post', '/me/skips').send({ date: TOMORROW })).status).toBe(201);
      res = await api('get', '/admin/demand');
      expect(res.body).toMatchObject({ products: [], stops: 0, skipped: { skip: 1 } });
    });

    it('after 8 PM it is locked: later changes no longer move it', async () => {
      const res = await api('get', '/admin/demand', AFTER_CUTOFF);
      expect(res.body).toMatchObject({ date: TOMORROW, locked: true });
      expect(res.body.products[0].quantity).toBe(2);

      const skip = await consumer('post', '/me/skips', AFTER_CUTOFF).send({ date: TOMORROW });
      expect(skip.status).toBe(409);
      expect((await api('get', '/admin/demand', AFTER_CUTOFF)).body.products[0].quantity).toBe(2);
    });

    it('exports the sheet as CSV', async () => {
      const res = await api('get', '/admin/demand.csv');
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.text).toContain('Product,Unit,Category,Indiranagar AM,Total,Customers');
      expect(res.text).toContain('Cow Milk,500 ml,milk,2,2,1');
    });
  });

  describe('products', () => {
    it('a new price applies to unlocked orders; switching a product off removes it from them', async () => {
      const created = await api('post', '/admin/products').send({ name: 'A2 Milk', category: 'milk', unit_label: '500 ml', price_paise: 4500 });
      expect(created.status).toBe(201);

      await api('patch', `/admin/products/${w.milk.id}`).send({ price_paise: 3500 });
      let plan = await consumer('get', '/me/home');
      expect(plan.body.next_delivery.payable_paise).toBe(7000);

      await api('patch', `/admin/products/${w.milk.id}`).send({ is_active: false });
      expect((await api('get', '/admin/demand')).body.products).toEqual([]);
      const list = await api('get', '/admin/products');
      expect(list.body.products.find((p) => p.id === w.milk.id)).toMatchObject({ is_active: false, active_subscriptions: 1 });
    });

    it('refuses a duplicate name and unit', async () => {
      const res = await api('post', '/admin/products').send({ name: 'Cow Milk', category: 'milk', unit_label: '500 ml', price_paise: 3000 });
      expect(res.status).toBe(409);
    });
  });

  describe('customers and wallet adjustments', () => {
    it('lists customers with subscriptions and balance', async () => {
      const res = await api('get', '/admin/customers?search=asha');
      expect(res.body.customers).toEqual([expect.objectContaining({
        name: 'Asha', wallet_balance_paise: 50000, route_name: 'Indiranagar AM',
        subscriptions: [expect.objectContaining({ name: 'Cow Milk', quantity: 2, frequency: 'Every day' })],
      })]);
    });

    it('a credit needs a reason, and the same form submitted twice credits once', async () => {
      const noReason = await api('post', `/admin/customers/${w.customer.id}/wallet`).send({ direction: 'credit', amount_paise: 5000, reason: '', idempotency_key: randomUUID() });
      expect(noReason.status).toBe(400);

      const body = { direction: 'credit', amount_paise: 5000, reason: 'Spoilt milk on 7 Dec', idempotency_key: randomUUID() };
      await Promise.all([1, 2, 3].map(() => api('post', `/admin/customers/${w.customer.id}/wallet`).send(body)));
      expect(await balance(w.customer.id)).toBe(55000);
      const entries = await walletEntries(w.customer.id);
      expect(entries).toEqual([expect.objectContaining({ type: 'admin_credit', amount_paise: 5000, reason: 'Spoilt milk on 7 Dec', created_by: admin.id })]);
    });

    it("a debit can't take the balance below zero", async () => {
      const res = await api('post', `/admin/customers/${w.customer.id}/wallet`).send({ direction: 'debit', amount_paise: 60000, reason: 'Correction', idempotency_key: randomUUID() });
      expect(res.status).toBe(409);
      const ok = await api('post', `/admin/customers/${w.customer.id}/wallet`).send({ direction: 'debit', amount_paise: 1000, reason: 'Correction', idempotency_key: randomUUID() });
      expect(ok.body).toMatchObject({ balance_paise: 49000 });
    });
  });

  describe('riders and routes', () => {
    it('adds a rider; a phone number can only belong to one person', async () => {
      const res = await api('post', '/admin/riders').send({ name: 'Mahesh', phone: '98450 11111' });
      expect(res.body).toMatchObject({ name: 'Mahesh', phone: '9845011111' });
      expect((await api('post', '/admin/riders').send({ name: 'Copy', phone: '9845011111' })).status).toBe(409);
    });

    it("giving a route to another rider moves today's open stops to them", async () => {
      await api('get', '/admin/dashboard', atIst(TOMORROW, '05:00')); // locks the 9th
      const standIn = await createRider('Suresh');
      const res = await api('patch', `/admin/routes/${w.route.id}`, atIst(TOMORROW, '05:10')).send({ rider_id: standIn.id });
      expect(res.body.moved_stops).toBe(1);
      expect((await deliveryFor(w.customer.id, TOMORROW)).rider_id).toBe(standIn.id);

      const riderView = await as(signToken(standIn))('get', '/rider/route?day=today', atIst(TOMORROW, '05:15'));
      expect(riderView.body.stops.map((s) => s.customer.name)).toEqual(['Asha']);
    });

    it('sets the customers on a route in order, taking others off', async () => {
      const bala = await createCustomer({ name: 'Bala' });
      const res = await api('put', `/admin/routes/${w.route.id}/stops`).send({ customer_ids: [bala.id] });
      expect(res.body).toMatchObject({ customers: 1, removed: 1 });

      const routes = (await api('get', '/admin/routes')).body;
      expect(routes.routes[0].customers.map((c) => c.name)).toEqual(['Bala']);
      expect(routes.unassigned.map((c) => c.name)).toEqual(['Asha']);
    });
  });

  it("today's status counts delivered, pending and not delivered per route", async () => {
    const second = await createCustomer({ name: 'Bala', routeId: w.route.id, sequence: 2 });
    await createSubscription(second.id, w.milk.id, { quantity: 1 });
    const res = await api('get', '/admin/dashboard', atIst(TOMORROW, '05:00'));
    expect(res.body).toMatchObject({ date: TOMORROW, totals: { pending: 2, due: 2 }, on_time_rate: 0 });
    expect(res.body.routes).toEqual([expect.objectContaining({ route: 'Indiranagar AM', rider: 'Ravi Rider', pending: 2 })]);

    const late = await api('get', '/admin/dashboard', atIst(TOMORROW, '07:05'));
    expect(late.body.totals).toMatchObject({ pending: 0, not_delivered: 2 });
  });

  describe('offers', () => {
    const bonus = { type: 'recharge_bonus', name: '₹150 on ₹3,000', min_recharge_paise: 300000, bonus_paise: 15000, per_customer_limit: 1, starts_at: atIst(TODAY, '00:00').toISOString() };

    it('creates an offer the recharge quote uses, and switching it off stops it', async () => {
      const created = await api('post', '/admin/offers').send(bonus);
      expect(created.status).toBe(201);
      expect(created.body.status).toBe('live');

      let quote = await consumer('post', '/me/wallet/quote').send({ amount_paise: 300000 });
      expect(quote.body.bonusPaise).toBe(15000);

      await api('patch', `/admin/offers/${created.body.id}`).send({ is_active: false });
      quote = await consumer('post', '/me/wallet/quote').send({ amount_paise: 300000 });
      expect(quote.body.bonusPaise).toBe(0);
    });

    it('a future start date makes it scheduled', async () => {
      const res = await api('post', '/admin/offers').send({ ...bonus, starts_at: atIst('2026-12-20', '00:00').toISOString() });
      expect(res.body.status).toBe('scheduled');
      expect((await consumer('post', '/me/wallet/quote').send({ amount_paise: 300000 })).body.bonusPaise).toBe(0);
    });

    it('checks the values each type needs, and the dates', async () => {
      expect((await api('post', '/admin/offers').send({ ...bonus, bonus_paise: undefined })).status).toBe(400);
      const backwards = { ...bonus, ends_at: atIst('2026-12-01', '00:00').toISOString() };
      expect((await api('post', '/admin/offers').send(backwards)).status).toBe(400);
    });

    it('reports how many customers used an offer and the total given', async () => {
      const created = (await api('post', '/admin/offers').send(bonus)).body;
      await query(
        `INSERT INTO offer_redemptions (offer_id, customer_id, usage_number) VALUES ($1, $2, 1)`,
        [created.id, w.customer.id],
      );
      await query(
        `INSERT INTO wallet_transactions (customer_id, type, amount_paise, balance_after_paise, description, idempotency_key, offer_id)
         VALUES ($1, 'offer_bonus', 15000, 65000, 'bonus', 'bonus:test', $2)`,
        [w.customer.id, created.id],
      );
      const list = await api('get', '/admin/offers');
      expect(list.body.offers.find((o) => o.id === created.id)).toMatchObject({ customers_used: 1, uses: 1, discount_given_paise: 15000 });
    });
  });

  describe('settings', () => {
    it('validates times and keeps the lockout after deliveries start', async () => {
      expect((await api('put', '/admin/settings').send({ order_cutoff_time: '8pm' })).status).toBe(400);
      expect((await api('put', '/admin/settings').send({ rider_lockout_time: '04:00' })).status).toBe(400);
    });

    it('a later cutoff does not reopen a tomorrow that is already locked', async () => {
      await api('get', '/admin/demand', AFTER_CUTOFF); // tomorrow locks at 8 PM
      const res = await api('put', '/admin/settings', atIst(TODAY, '20:30')).send({ order_cutoff_time: '22:00' });
      expect(res.body.settings.order_cutoff_time).toMatch(/^22:00/);
      expect(res.body.notes.join(' ')).toMatch(/already locked/);

      // By the clock alone 20:30 < 22:00, but the stops are frozen: the skip must be refused.
      const skip = await consumer('post', '/me/skips', atIst(TODAY, '20:30')).send({ date: TOMORROW });
      expect(skip.status).toBe(409);
      expect(skip.body.error.details.nextAvailableDate).toBe('2026-12-10');
    });

    it("an earlier cutoff locks tomorrow at once if it has passed", async () => {
      await api('put', '/admin/settings', atIst(TODAY, '18:30')).send({ order_cutoff_time: '18:00' });
      expect((await api('get', '/admin/demand', atIst(TODAY, '18:31'))).body.locked).toBe(true);
    });
  });
});
